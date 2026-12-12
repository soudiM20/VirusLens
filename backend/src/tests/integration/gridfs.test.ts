import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { DeletionJob } from '../../models/DeletionJob.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentChunkModel } from '../../models/DocumentChunk.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import { waitForAllIngestions } from '../../services/ingestion.service.js';
import {
  deletePrivatePdf,
  PDF_GRIDFS_BUCKET,
  privatePdfExists,
  readPrivatePdf,
  savePrivatePdf
} from '../../services/storage.service.js';
import { createMockEmbeddingClient } from '../helpers/mockClients.js';
import { createMultiPageTestPdf, createSinglePageTextPdf } from '../helpers/pdfFixtures.js';

describe('MongoDB GridFS PDF Storage Integration', () => {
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

  async function registerUser(email: string, name: string): Promise<{ token: string; userId: string }> {
    const res = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'StrongPassword123!'
    });
    return {
      token: res.body.token as string,
      userId: res.body.user.id as string
    };
  }

  it('persists uploaded PDF in GridFS with owner metadata and streams exact bytes back', async () => {
    const { token, userId } = await registerUser('gridfs-owner@example.com', 'Owner');
    const pdfBuffer = await createMultiPageTestPdf();

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdfBuffer, { filename: 'gridfs-doc.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(202);
    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    const doc = await DocumentModel.findById(docId).lean();
    expect(doc).not.toBeNull();
    expect(doc!.storedFileRef).toMatch(new RegExp(`^${userId}/[a-f0-9]{24}\\.pdf$`));
    expect(await privatePdfExists(doc!.storedFileRef)).toBe(true);

    const filesCount = await mongoose.connection.db!
      .collection(`${PDF_GRIDFS_BUCKET}.files`)
      .countDocuments({ 'metadata.userId': userId });
    const chunksCount = await mongoose.connection.db!
      .collection(`${PDF_GRIDFS_BUCKET}.chunks`)
      .countDocuments({});
    expect(filesCount).toBe(1);
    expect(chunksCount).toBeGreaterThanOrEqual(1);

    const streamRes = await request(app)
      .get(`/api/documents/${docId}/file`)
      .set('Authorization', `Bearer ${token}`);

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.compare(Buffer.from(streamRes.body), pdfBuffer)).toBe(0);
  });

  it('enforces user ownership and rejects invalid or cross-tenant storage references', async () => {
    const alice = await registerUser('gridfs-alice@example.com', 'Alice');
    const bob = await registerUser('gridfs-bob@example.com', 'Bob');

    const alicePdf = await createSinglePageTextPdf('Alice Secret', 'Confidential GridFS content.');
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${alice.token}`)
      .attach('file', alicePdf, { filename: 'alice.pdf', contentType: 'application/pdf' });
    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    // Cross-user API streaming, replacement, and deletion are blocked with 404
    const bobStream = await request(app)
      .get(`/api/documents/${docId}/file`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobStream.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobDelete.status).toBe(404);

    // Direct storage-layer tenant & path-traversal checks
    const saved = await savePrivatePdf(alice.userId, alicePdf);
    const fileIdPart = saved.storageRef.split('/')[1];
    const forgedCrossTenantRef = `${bob.userId}/${fileIdPart}`;

    await expect(readPrivatePdf(forgedCrossTenantRef)).rejects.toMatchObject({
      statusCode: 404,
      code: 'FILE_NOT_FOUND'
    });
    expect(await privatePdfExists(forgedCrossTenantRef)).toBe(false);
    await expect(readPrivatePdf('../etc/passwd')).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_STORAGE_REF'
    });

    // Bob attempting to delete Alice's file via forged ref must not delete Alice's file
    await deletePrivatePdf(forgedCrossTenantRef);
    expect(await privatePdfExists(saved.storageRef)).toBe(true);
  });

  it('streams versioned PDFs after replacement and purges all GridFS files and chunks on delete', async () => {
    const { token, userId } = await registerUser('gridfs-versions@example.com', 'Versioner');
    const v1Pdf = await createSinglePageTextPdf('Version One', 'GridFS version 1 body.');
    const v2Pdf = await createSinglePageTextPdf('Version Two', 'GridFS version 2 body.');

    const v1Res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v1Pdf, { filename: 'policy-v1.pdf', contentType: 'application/pdf' });
    const docId = v1Res.body.document.id as string;
    await waitForAllIngestions();

    const v2Res = await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v2Pdf, { filename: 'policy-v2.pdf', contentType: 'application/pdf' });
    expect(v2Res.status).toBe(202);
    await waitForAllIngestions();

    const filesBeforeDelete = await mongoose.connection.db!
      .collection(`${PDF_GRIDFS_BUCKET}.files`)
      .countDocuments({ 'metadata.userId': userId });
    expect(filesBeforeDelete).toBe(2);

    const streamV1 = await request(app)
      .get(`/api/documents/${docId}/file?version=1`)
      .set('Authorization', `Bearer ${token}`);
    expect(streamV1.status).toBe(200);
    expect(Buffer.compare(Buffer.from(streamV1.body), v1Pdf)).toBe(0);

    const streamV2 = await request(app)
      .get(`/api/documents/${docId}/file?version=2`)
      .set('Authorization', `Bearer ${token}`);
    expect(streamV2.status).toBe(200);
    expect(Buffer.compare(Buffer.from(streamV2.body), v2Pdf)).toBe(0);

    const delRes = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.status).toBe('completed');

    const filesAfterDelete = await mongoose.connection.db!
      .collection(`${PDF_GRIDFS_BUCKET}.files`)
      .countDocuments({});
    const chunksAfterDelete = await mongoose.connection.db!
      .collection(`${PDF_GRIDFS_BUCKET}.chunks`)
      .countDocuments({});
    expect(filesAfterDelete).toBe(0);
    expect(chunksAfterDelete).toBe(0);
  });
});
