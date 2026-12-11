import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { setQdrantClientForTesting } from '../../config/qdrant.js';
import { DeletionJob } from '../../models/DeletionJob.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import { waitForAllIngestions } from '../../services/ingestion.service.js';
import { createMockEmbeddingClient, InMemoryQdrantMock } from '../helpers/mockClients.js';
import { createMultiPageTestPdf } from '../helpers/pdfFixtures.js';

describe('Document Management & Ingestion API (/api/documents)', () => {
  let mongoServer: MongoMemoryServer;
  let tempUploadDir: string;
  const qdrantMock = new InMemoryQdrantMock();
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'virallens-uploads-'));
    process.env.UPLOAD_DIR = tempUploadDir;
    setOpenAIClientForTesting(createMockEmbeddingClient());
    setQdrantClientForTesting(qdrantMock.client);
  });

  beforeEach(async () => {
    await waitForAllIngestions();
    qdrantMock.resetPoints();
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

  async function registerAndGetToken(email: string, name = 'Test User'): Promise<string> {
    const res = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'StrongPassword123!'
    });
    return res.body.token as string;
  }

  it('rejects unauthorized upload requests with 401', async () => {
    const pdf = await createMultiPageTestPdf();
    const res = await request(app)
      .post('/api/documents/upload')
      .attach('file', pdf, { filename: 'policy.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(401);
  });

  it('uploads a valid PDF, extracts pages & chunks asynchronously, and lists user documents', async () => {
    const token = await registerAndGetToken('alice@example.com', 'Alice');
    const pdf = await createMultiPageTestPdf();

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdf, { filename: '../../evil/Contract_v1.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(202);
    expect(uploadRes.body.document.originalFilename).toBe('Contract_v1.pdf');
    expect(uploadRes.body.document.latestVersion).toBe(1);
    expect(uploadRes.body.version.versionNumber).toBe(1);

    await waitForAllIngestions();

    const docId = uploadRes.body.document.id as string;
    const detailRes = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.document.status).toBe('ready');
    expect(detailRes.body.document.activeVersion).toBe(1);

    const versionsRes = await request(app)
      .get(`/api/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${token}`);

    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.versions).toHaveLength(1);
    expect(versionsRes.body.versions[0].status).toBe('ready');
    expect(versionsRes.body.versions[0].extractionMetadata).toMatchObject({
      pageCount: 3,
      nonEmptyPageCount: 2,
      emptyPageNumbers: [2],
      tablePagesCount: 1,
      extractor: 'pdfjs-dist'
    });
    expect(versionsRes.body.versions[0].extractionMetadata.chunkCount).toBeGreaterThanOrEqual(2);

    const listRes = await request(app)
      .get('/api/documents')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.documents).toHaveLength(1);
  });

  it('rejects disguised non-PDF files via magic-byte check', async () => {
    const token = await registerAndGetToken('bob@example.com', 'Bob');
    const fakePdf = Buffer.from('This is plain text pretending to be a PDF', 'utf8');

    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', fakePdf, { filename: 'fake.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_PDF_MAGIC_BYTES');
  });

  it('marks corrupted PDFs with %PDF- header as failed without crashing server', async () => {
    const token = await registerAndGetToken('corrupt@example.com', 'Corrupt Tester');
    const brokenPdf = Buffer.from('%PDF-1.7\n%broken-content', 'utf8');

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', brokenPdf, { filename: 'broken.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(202);
    await waitForAllIngestions();

    const detailRes = await request(app)
      .get(`/api/documents/${uploadRes.body.document.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.document.status).toBe('failed');
    expect(detailRes.body.document.activeVersion).toBeNull();
    expect(detailRes.body.document.lastError).toContain('Failed to parse PDF');
  });

  it('rejects oversized files exceeding MAX_FILE_SIZE_MB with 413', async () => {
    const token = await registerAndGetToken('big@example.com', 'Big Uploader');
    const overLimit = Buffer.alloc(26 * 1024 * 1024, 0x20);
    Buffer.from('%PDF-1.4\n').copy(overLimit, 0);

    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', overLimit, { filename: 'huge.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('strictly isolates documents across users (list, get, versions, delete)', async () => {
    const aliceToken = await registerAndGetToken('alice-iso@example.com', 'Alice');
    const bobToken = await registerAndGetToken('bob-iso@example.com', 'Bob');
    const pdf = await createMultiPageTestPdf();

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${aliceToken}`)
      .attach('file', pdf, { filename: 'alice-secret.pdf', contentType: 'application/pdf' });

    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    // Bob sees empty list
    const bobList = await request(app)
      .get('/api/documents')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobList.status).toBe(200);
    expect(bobList.body.documents).toHaveLength(0);

    // Bob cannot view, view versions, or delete Alice's document
    const bobGet = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobGet.status).toBe(404);

    const bobVersions = await request(app)
      .get(`/api/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobVersions.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobDelete.status).toBe(404);

    // Alice still owns her document
    const aliceGet = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(aliceGet.status).toBe(200);

    // Owner can stream private PDF file; cross-user is rejected with 404
    const aliceFile = await request(app)
      .get(`/api/documents/${docId}/file`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(aliceFile.status).toBe(200);
    expect(aliceFile.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(aliceFile.body).subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const bobFile = await request(app)
      .get(`/api/documents/${docId}/file`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobFile.status).toBe(404);
  });

  it('deletes stored PDF file, DocumentVersion records, and Document metadata on DELETE', async () => {
    const token = await registerAndGetToken('del@example.com', 'Deleter');
    const pdf = await createMultiPageTestPdf();

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdf, { filename: 'to-delete.pdf', contentType: 'application/pdf' });

    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    const dbDoc = await DocumentModel.findById(docId);
    expect(dbDoc).not.toBeNull();
    const diskPath = path.resolve(tempUploadDir, dbDoc!.storedFileRef);
    await expect(fs.stat(diskPath)).resolves.toBeDefined();

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.deletedDocumentId).toBe(docId);
    expect(delRes.body.deletedVersionsCount).toBe(1);

    // Verify disk file, MongoDB Document, and MongoDB DocumentVersion are gone
    await expect(fs.stat(diskPath)).rejects.toThrow();
    expect(await DocumentModel.findById(docId)).toBeNull();
    expect(await DocumentVersion.find({ documentId: docId })).toHaveLength(0);

    const afterGet = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(afterGet.status).toBe(404);
  });
});
