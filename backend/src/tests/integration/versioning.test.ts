import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { setQdrantClientForTesting } from '../../config/qdrant.js';
import { DocumentModel } from '../../models/Document.js';
import { DocumentVersion } from '../../models/DocumentVersion.js';
import { User } from '../../models/User.js';
import { setOpenAIClientForTesting } from '../../services/embedding.service.js';
import { waitForAllIngestions } from '../../services/ingestion.service.js';
import { searchActiveUserVectors } from '../../services/vector.service.js';
import {
  createMockEmbeddingClient,
  deterministicMockVector,
  InMemoryQdrantMock
} from '../helpers/mockClients.js';
import { createSinglePageTextPdf } from '../helpers/pdfFixtures.js';

describe('Document Version Replacement (/api/documents/:id/replace)', () => {
  let mongoServer: MongoMemoryServer;
  let tempUploadDir: string;
  const qdrantMock = new InMemoryQdrantMock();
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'virallens-ver-'));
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

  async function registerUser(email: string): Promise<{ token: string; userId: string }> {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Version Tester',
      email,
      password: 'StrongPassword123!'
    });
    return { token: res.body.token as string, userId: res.body.user.id as string };
  }

  it('replaces v1 with v2, cleans obsolete v1 vectors, and preserves v2 if v3 fails', async () => {
    const { token, userId } = await registerUser('ver@example.com');
    const v1Pdf = await createSinglePageTextPdf(
      'Refund Policy v1',
      'Customers may request a refund within 14 days of purchase.'
    );

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v1Pdf, { filename: 'policy_v1.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(202);
    const docId = uploadRes.body.document.id as string;
    await waitForAllIngestions();

    // Verify v1 is active in Qdrant
    let hits = await searchActiveUserVectors({
      userId,
      queryVector: deterministicMockVector('refund days'),
      client: qdrantMock.client
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].payload.documentVersion).toBe(1);
    expect(hits[0].payload.text).toContain('14 days');

    // Replace with v2
    const v2Pdf = await createSinglePageTextPdf(
      'Refund Policy v2',
      'Customers may request a refund within 30 days of purchase.'
    );
    const replaceRes = await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', v2Pdf, { filename: 'policy_v2.pdf', contentType: 'application/pdf' });
    expect(replaceRes.status).toBe(202);
    expect(replaceRes.body.version.versionNumber).toBe(2);
    await waitForAllIngestions();

    // Verify only v2 is active and v1 vectors were purged from Qdrant
    const allPoints = qdrantMock.getAllPoints();
    expect(allPoints).toHaveLength(1);
    expect(allPoints[0].payload.documentVersion).toBe(2);
    expect(allPoints[0].payload.isActiveVersion).toBe(true);

    hits = await searchActiveUserVectors({
      userId,
      queryVector: deterministicMockVector('refund days'),
      client: qdrantMock.client
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].payload.documentVersion).toBe(2);
    expect(hits[0].payload.text).toContain('30 days');

    // Replace with corrupted v3 -> must fail without breaking active v2!
    const brokenV3 = Buffer.from('%PDF-1.7\n%%corrupted-v3-content', 'utf8');
    const failedReplaceRes = await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', brokenV3, { filename: 'policy_v3.pdf', contentType: 'application/pdf' });
    expect(failedReplaceRes.status).toBe(202);
    expect(failedReplaceRes.body.version.versionNumber).toBe(3);
    await waitForAllIngestions();

    const docAfterFailedV3 = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(docAfterFailedV3.status).toBe(200);
    expect(docAfterFailedV3.body.document.status).toBe('ready');
    expect(docAfterFailedV3.body.document.activeVersion).toBe(2);
    expect(docAfterFailedV3.body.document.latestVersion).toBe(3);
    expect(docAfterFailedV3.body.document.lastError).toContain('Failed to parse PDF');

    const versionsRes = await request(app)
      .get(`/api/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${token}`);
    expect(versionsRes.body.versions.map((v: { versionNumber: number; status: string }) => [v.versionNumber, v.status])).toEqual([
      [3, 'failed'],
      [2, 'ready'],
      [1, 'superseded']
    ]);

    // Retrieval still returns v2 only!
    hits = await searchActiveUserVectors({
      userId,
      queryVector: deterministicMockVector('refund days'),
      client: qdrantMock.client
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].payload.documentVersion).toBe(2);
  });

  it('prevents cross-user document replacement and concurrent replacement while processing', async () => {
    const alice = await registerUser('alice-ver@example.com');
    const bob = await registerUser('bob-ver@example.com');
    const pdf = await createSinglePageTextPdf('Alice Contract', 'Alice confidential terms.');

    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${alice.token}`)
      .attach('file', pdf, { filename: 'alice.pdf', contentType: 'application/pdf' });
    const docId = uploadRes.body.document.id as string;

    // Concurrent replace while v1 is still pending/processing returns 409
    const concurrentRes = await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${alice.token}`)
      .attach('file', pdf, { filename: 'alice_v2.pdf', contentType: 'application/pdf' });
    expect(concurrentRes.status).toBe(409);
    expect(concurrentRes.body.error.code).toBe('VERSION_PROCESSING_IN_PROGRESS');

    await waitForAllIngestions();

    // Cross-user replace by Bob returns 404
    const bobReplace = await request(app)
      .post(`/api/documents/${docId}/replace`)
      .set('Authorization', `Bearer ${bob.token}`)
      .attach('file', pdf, { filename: 'hijack.pdf', contentType: 'application/pdf' });
    expect(bobReplace.status).toBe(404);
  });
});
