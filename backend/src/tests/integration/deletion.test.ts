import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { setQdrantClientForTesting, type QdrantClientLike } from '../../config/qdrant.js';
import { DeletionJob } from '../../models/DeletionJob.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { processPendingDeletionJobs } from '../../services/deletion.service.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import { waitForAllIngestions } from '../../services/ingestion.service.js';
import { countDocumentVectors } from '../../services/vector.service.js';
import { createMockEmbeddingClient, InMemoryQdrantMock } from '../helpers/mockClients.js';
import { createSinglePageTextPdf } from '../helpers/pdfFixtures.js';

describe('Coordinated Deletion Synchronization & Retry', () => {
  let mongoServer: MongoMemoryServer;
  let tempUploadDir: string;
  const qdrantMock = new InMemoryQdrantMock();
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'virallens-del-'));
    process.env.UPLOAD_DIR = tempUploadDir;
    setOpenAIClientForTesting(createMockEmbeddingClient());
    setQdrantClientForTesting(qdrantMock.client);
  });

  beforeEach(async () => {
    await waitForAllIngestions();
    qdrantMock.resetPoints();
    setQdrantClientForTesting(qdrantMock.client);
    await DeletionJob.deleteMany({});
    await DocumentVersion.deleteMany({});
    await DocumentModel.deleteMany({});
    await User.deleteMany({});
  });

  afterAll(async () => {
    await waitForAllIngestions();
    setOpenAIClientForTesting(null);
    setQdrantClientForTesting(null);
    await disconnectDatabase();
    await mongoServer.stop();
    await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  async function uploadReadyDoc(email: string): Promise<{ token: string; userId: string; docId: string; diskPath: string }> {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Deletion Tester',
      email,
      password: 'StrongPassword123!'
    });
    const token = reg.body.token as string;
    const userId = reg.body.user.id as string;

    const pdf = await createSinglePageTextPdf('Secret Memo', 'Do not retain after deletion.');
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdf, { filename: 'memo.pdf', contentType: 'application/pdf' });

    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    const dbDoc = await DocumentModel.findById(docId);
    const diskPath = path.resolve(tempUploadDir, dbDoc!.storedFileRef);
    return { token, userId, docId, diskPath };
  }

  it('removes Qdrant vectors, disk files across versions, and MongoDB docs on delete', async () => {
    const { token, userId, docId, diskPath } = await uploadReadyDoc('del-full@example.com');

    // Upload a v2 replacement so there are 2 stored files to clean up
    const v2Pdf = await createSinglePageTextPdf('Secret Memo v2', 'Updated sensitive data.');
    await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v2Pdf, { filename: 'memo_v2.pdf', contentType: 'application/pdf' });
    await waitForAllIngestions();

    const v2Doc = await DocumentModel.findById(docId);
    const v2DiskPath = path.resolve(tempUploadDir, v2Doc!.storedFileRef);
    expect(await countDocumentVectors({ userId, documentId: docId, client: qdrantMock.client })).toBe(1);

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.status).toBe('completed');
    expect(await countDocumentVectors({ userId, documentId: docId, client: qdrantMock.client })).toBe(0);
    await expect(fs.stat(diskPath)).rejects.toThrow();
    await expect(fs.stat(v2DiskPath)).rejects.toThrow();
    expect(await DocumentModel.findById(docId)).toBeNull();
    expect(await DocumentVersion.find({ documentId: docId })).toHaveLength(0);
  });

  it('handles partial Qdrant deletion failure, hides document immediately, and succeeds on idempotent retry', async () => {
    const { token, userId, docId, diskPath } = await uploadReadyDoc('del-partial@example.com');

    // Simulate Qdrant failing during delete
    const failingQdrantClient: QdrantClientLike = {
      ...qdrantMock.client,
      delete: async () => {
        throw new Error('Qdrant transient timeout');
      }
    };
    setQdrantClientForTesting(failingQdrantClient);

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(202);
    expect(delRes.body.status).toBe('deleting');

    // Document is immediately inaccessible via APIs
    const listRes = await request(app)
      .get('/api/documents')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.body.documents).toHaveLength(0);

    const getRes = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(404);

    // DeletionJob records partial state
    const job = await DeletionJob.findOne({ documentId: docId });
    expect(job).not.toBeNull();
    expect(job!.status).toBe('failed');
    expect(job!.qdrantDeleted).toBe(false);
    expect(job!.attempts).toBe(1);

    // Restore healthy Qdrant and run retry worker
    setQdrantClientForTesting(qdrantMock.client);
    const completed = await processPendingDeletionJobs(
      { qdrantClient: qdrantMock.client },
      { ignoreRetrySchedule: true }
    );
    expect(completed).toBe(1);

    // Verify all stores are now clean and retry is idempotent
    expect(await countDocumentVectors({ userId, documentId: docId, client: qdrantMock.client })).toBe(0);
    await expect(fs.stat(diskPath)).rejects.toThrow();
    expect(await DocumentModel.findById(docId)).toBeNull();
    expect(await DocumentVersion.find({ documentId: docId })).toHaveLength(0);

    const updatedJob = await DeletionJob.findById(job!._id);
    expect(updatedJob!.status).toBe('completed');
    expect(updatedJob!.qdrantDeleted).toBe(true);
    expect(updatedJob!.filesDeleted).toBe(true);
    expect(updatedJob!.mongoDeleted).toBe(true);

    // Second pass does nothing (idempotent)
    const secondRun = await processPendingDeletionJobs(
      { qdrantClient: qdrantMock.client },
      { ignoreRetrySchedule: true }
    );
    expect(secondRun).toBe(0);
  });
});
