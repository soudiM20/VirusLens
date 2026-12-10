import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { ensureQdrantCollection, setQdrantClientForTesting } from '../../config/qdrant.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import {
  recoverInterruptedIngestions,
  waitForAllIngestions
} from '../../services/ingestion.service.js';
import { savePrivatePdf } from '../../services/storage.service.js';
import { upsertDocumentVectors } from '../../services/vector.service.js';
import {
  createMockEmbeddingClient,
  deterministicMockVector,
  InMemoryQdrantMock
} from '../helpers/mockClients.js';
import { createSinglePageTextPdf } from '../helpers/pdfFixtures.js';

describe('Background Ingestion Recovery & Safe Retry', () => {
  let mongoServer: MongoMemoryServer;
  let tempUploadDir: string;
  const qdrantMock = new InMemoryQdrantMock();
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'virallens-rec-'));
    process.env.UPLOAD_DIR = tempUploadDir;
    setOpenAIClientForTesting(createMockEmbeddingClient());
    setQdrantClientForTesting(qdrantMock.client);
  });

  beforeEach(async () => {
    await waitForAllIngestions();
    qdrantMock.resetPoints();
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

  it('recovers documents stuck in processing after restart and cleans stale partial vectors', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Recovery User',
      email: 'rec@example.com',
      password: 'StrongPassword123!'
    });
    const userId = reg.body.user.id as string;

    const pdf = await createSinglePageTextPdf('Crash Recovery Doc', 'Recovered content after server restart.');
    const stored = await savePrivatePdf(userId, pdf);

    const doc = await DocumentModel.create({
      userId,
      originalFilename: 'crashed.pdf',
      storedFileRef: stored.storageRef,
      mimeType: 'application/pdf',
      fileSize: stored.fileSize,
      activeVersion: null,
      latestVersion: 1,
      status: 'processing'
    });

    await DocumentVersion.create({
      documentId: doc._id,
      userId,
      versionNumber: 1,
      originalFilename: 'crashed.pdf',
      storageRef: stored.storageRef,
      mimeType: 'application/pdf',
      fileSize: stored.fileSize,
      sha256: stored.sha256,
      status: 'processing'
    });

    // Seed an orphaned partial vector from the crashed attempt
    await ensureQdrantCollection(qdrantMock.client);
    await upsertDocumentVectors({
      chunks: [
        {
          userId,
          documentId: doc._id.toString(),
          documentVersion: 1,
          pageNumber: 1,
          chunkIndex: 99,
          text: 'stale orphaned partial chunk',
          hasTable: false
        }
      ],
      documentName: 'crashed.pdf',
      embeddings: [deterministicMockVector('stale')],
      isActiveVersion: false,
      client: qdrantMock.client
    });
    expect(qdrantMock.getAllPoints()).toHaveLength(1);

    const recovered = await recoverInterruptedIngestions({
      embeddingClient: createMockEmbeddingClient(),
      qdrantClient: qdrantMock.client
    });
    expect(recovered).toBe(1);

    await waitForAllIngestions();

    const updatedDoc = await DocumentModel.findById(doc._id);
    expect(updatedDoc!.status).toBe('ready');
    expect(updatedDoc!.activeVersion).toBe(1);

    const points = qdrantMock.getAllPoints();
    expect(points).toHaveLength(1);
    expect(points[0].payload.chunkIndex).toBe(0);
    expect(points[0].payload.isActiveVersion).toBe(true);
  });

  it('allows safely retrying a failed upload via POST /api/documents/:id/retry', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Retry User',
      email: 'retry@example.com',
      password: 'StrongPassword123!'
    });
    const token = reg.body.token as string;

    // Force OpenAI failure during initial upload
    setOpenAIClientForTesting({
      embeddings: {
        async create() {
          throw Object.assign(new Error('Invalid key'), { status: 401 });
        }
      }
    });

    const pdf = await createSinglePageTextPdf('Retryable Doc', 'This should succeed on retry.');
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdf, { filename: 'retry.pdf', contentType: 'application/pdf' });
    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    const failedRes = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(failedRes.body.document.status).toBe('failed');

    // Restore healthy OpenAI client and trigger retry endpoint
    setOpenAIClientForTesting(createMockEmbeddingClient());
    const retryRes = await request(app)
      .post(`/api/documents/${docId}/retry`)
      .set('Authorization', `Bearer ${token}`);
    expect(retryRes.status).toBe(202);
    await waitForAllIngestions();

    const readyRes = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(readyRes.body.document.status).toBe('ready');
    expect(readyRes.body.document.activeVersion).toBe(1);
  });
});
