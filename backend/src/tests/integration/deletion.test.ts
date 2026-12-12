import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { DeletionJob } from '../../models/DeletionJob.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentChunkModel } from '../../models/DocumentChunk.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { processPendingDeletionJobs } from '../../services/deletion.service.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import { waitForAllIngestions } from '../../services/ingestion.service.js';
import { PDF_GRIDFS_BUCKET, privatePdfExists } from '../../services/storage.service.js';
import { countDocumentVectors } from '../../services/vector.service.js';
import { createMockEmbeddingClient } from '../helpers/mockClients.js';
import { createSinglePageTextPdf } from '../helpers/pdfFixtures.js';

describe('Coordinated Deletion Synchronization & Retry', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    setOpenAIClientForTesting(createMockEmbeddingClient());
  });

  beforeEach(async () => {
    await waitForAllIngestions();
    await DocumentChunkModel.deleteMany({});
    await DeletionJob.deleteMany({});
    await DocumentVersion.deleteMany({});
    await DocumentModel.deleteMany({});
    await User.deleteMany({});
    await mongoose.connection.db?.collection(`${PDF_GRIDFS_BUCKET}.files`).deleteMany({});
    await mongoose.connection.db?.collection(`${PDF_GRIDFS_BUCKET}.chunks`).deleteMany({});
  });

  afterAll(async () => {
    await waitForAllIngestions();
    setOpenAIClientForTesting(null);
    await disconnectDatabase();
    await mongoServer.stop();
  });

  async function uploadReadyDoc(
    email: string
  ): Promise<{ token: string; userId: string; docId: string; storageRef: string }> {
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
    return { token, userId, docId, storageRef: dbDoc!.storedFileRef };
  }

  it('removes MongoDB chunk vectors, GridFS files across versions, and MongoDB docs on delete', async () => {
    const { token, userId, docId, storageRef } = await uploadReadyDoc('del-full@example.com');

    // Upload a v2 replacement so there are 2 stored files to clean up
    const v2Pdf = await createSinglePageTextPdf('Secret Memo v2', 'Updated sensitive data.');
    await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v2Pdf, { filename: 'memo_v2.pdf', contentType: 'application/pdf' });
    await waitForAllIngestions();

    const v2Doc = await DocumentModel.findById(docId);
    const v2StorageRef = v2Doc!.storedFileRef;
    expect(await countDocumentVectors({ userId, documentId: docId })).toBe(1);
    expect(await privatePdfExists(storageRef)).toBe(true);
    expect(await privatePdfExists(v2StorageRef)).toBe(true);

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.status).toBe('completed');
    expect(await countDocumentVectors({ userId, documentId: docId })).toBe(0);
    expect(await privatePdfExists(storageRef)).toBe(false);
    expect(await privatePdfExists(v2StorageRef)).toBe(false);
    expect(await DocumentModel.findById(docId)).toBeNull();
    expect(await DocumentVersion.find({ documentId: docId })).toHaveLength(0);
  });

  it('handles partial vector deletion failure, hides document immediately, and succeeds on idempotent retry', async () => {
    const { token, userId, docId, storageRef } = await uploadReadyDoc('del-partial@example.com');

    // Simulate MongoDB vector deletion failing once during delete
    const deleteSpy = vi
      .spyOn(DocumentChunkModel, 'deleteMany')
      .mockRejectedValueOnce(new Error('Transient vector delete timeout'));

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    deleteSpy.mockRestore();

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
    expect(job!.vectorsDeleted).toBe(false);
    expect(job!.attempts).toBe(1);

    // Run retry worker with healthy MongoDB
    const completed = await processPendingDeletionJobs({}, { ignoreRetrySchedule: true });
    expect(completed).toBe(1);

    // Verify all stores are now clean and retry is idempotent
    expect(await countDocumentVectors({ userId, documentId: docId })).toBe(0);
    expect(await privatePdfExists(storageRef)).toBe(false);
    expect(await DocumentModel.findById(docId)).toBeNull();
    expect(await DocumentVersion.find({ documentId: docId })).toHaveLength(0);

    const updatedJob = await DeletionJob.findById(job!._id);
    expect(updatedJob!.status).toBe('completed');
    expect(updatedJob!.vectorsDeleted).toBe(true);
    expect(updatedJob!.filesDeleted).toBe(true);
    expect(updatedJob!.mongoDeleted).toBe(true);

    // Second pass does nothing (idempotent)
    const secondRun = await processPendingDeletionJobs({}, { ignoreRetrySchedule: true });
    expect(secondRun).toBe(0);
  });
});
