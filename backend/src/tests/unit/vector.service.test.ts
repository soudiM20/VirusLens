import { describe, expect, it } from 'vitest';
import { ensureQdrantCollection, type QdrantClientLike } from '../../config/qdrant.js';
import {
  buildDeterministicPointId,
  countDocumentVectors,
  deleteDocumentVectors,
  searchActiveUserVectors,
  setVersionActiveState,
  upsertDocumentVectors
} from '../../services/vector.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { deterministicMockVector, InMemoryQdrantMock } from '../helpers/mockClients.js';

describe('vector.service & qdrant config', () => {
  it('generates deterministic RFC-4122 UUID v5 point IDs', () => {
    const id1 = buildDeterministicPointId('doc-abc', 1, 0);
    const id2 = buildDeterministicPointId('doc-abc', 1, 0);
    const idDiffVersion = buildDeterministicPointId('doc-abc', 2, 0);
    const idDiffChunk = buildDeterministicPointId('doc-abc', 1, 1);

    expect(id1).toBe(id2);
    expect(id1).not.toBe(idDiffVersion);
    expect(id1).not.toBe(idDiffChunk);
    expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('initializes collection with payload indexes and rejects mismatched vector dimensions', async () => {
    const qdrant = new InMemoryQdrantMock();
    await ensureQdrantCollection(qdrant.client, 'virallens_chunks', 1536);

    expect(qdrant.collections.has('virallens_chunks')).toBe(true);
    expect(qdrant.payloadIndexes.get('virallens_chunks')).toEqual(
      new Set(['userId', 'documentId', 'documentVersion', 'isActiveVersion', 'pageNumber'])
    );

    await expect(
      ensureQdrantCollection(qdrant.client, 'virallens_chunks', 768)
    ).rejects.toMatchObject({ code: 'QDRANT_DIMENSION_MISMATCH' });
  });

  it('surfaces QDRANT_UNAVAILABLE when Qdrant connection fails', async () => {
    const brokenClient = {
      collectionExists: async () => {
        throw new Error('ECONNREFUSED 127.0.0.1:6333');
      }
    } as unknown as QdrantClientLike;

    await expect(ensureQdrantCollection(brokenClient)).rejects.toMatchObject({
      statusCode: 503,
      code: 'QDRANT_UNAVAILABLE'
    });
  });

  it('enforces userId, isActiveVersion, and optional documentIds filtering in search', async () => {
    const qdrant = new InMemoryQdrantMock();
    await ensureQdrantCollection(qdrant.client, 'virallens_chunks', 1536);

    const chunks = [
      {
        userId: 'user-A',
        documentId: 'doc-1',
        documentVersion: 1,
        pageNumber: 1,
        chunkIndex: 0,
        text: 'User A old contract net 60 payment terms',
        hasTable: false
      },
      {
        userId: 'user-A',
        documentId: 'doc-1',
        documentVersion: 2,
        pageNumber: 2,
        chunkIndex: 0,
        text: 'User A new contract net 30 payment terms',
        hasTable: false
      },
      {
        userId: 'user-B',
        documentId: 'doc-2',
        documentVersion: 1,
        pageNumber: 1,
        chunkIndex: 0,
        text: 'User B secret merger contract',
        hasTable: false
      }
    ];

    // Upsert v1 (inactive), v2 (active) for user A, and doc-2 (active) for user B
    await upsertDocumentVectors({
      chunks: [chunks[0]],
      documentName: 'contract.pdf',
      embeddings: [deterministicMockVector(chunks[0].text)],
      isActiveVersion: false,
      client: qdrant.client
    });
    await upsertDocumentVectors({
      chunks: [chunks[1]],
      documentName: 'contract.pdf',
      embeddings: [deterministicMockVector(chunks[1].text)],
      isActiveVersion: true,
      client: qdrant.client
    });
    await upsertDocumentVectors({
      chunks: [chunks[2]],
      documentName: 'merger.pdf',
      embeddings: [deterministicMockVector(chunks[2].text)],
      isActiveVersion: true,
      client: qdrant.client
    });

    const userAHits = await searchActiveUserVectors({
      userId: 'user-A',
      queryVector: deterministicMockVector('payment terms'),
      client: qdrant.client
    });

    expect(userAHits).toHaveLength(1);
    expect(userAHits[0].payload.documentVersion).toBe(2);
    expect(userAHits[0].payload.userId).toBe('user-A');
    expect(userAHits[0].payload.pageNumber).toBe(2);

    // Filtering User A query to User B's documentId returns zero hits
    const crossTenantHits = await searchActiveUserVectors({
      userId: 'user-A',
      documentIds: ['doc-2'],
      queryVector: deterministicMockVector('secret merger'),
      client: qdrant.client
    });
    expect(crossTenantHits).toHaveLength(0);

    // Deactivating doc-1 v2 removes it from active search
    await setVersionActiveState({
      userId: 'user-A',
      documentId: 'doc-1',
      documentVersion: 2,
      isActiveVersion: false,
      client: qdrant.client
    });
    const afterDeactivate = await searchActiveUserVectors({
      userId: 'user-A',
      queryVector: deterministicMockVector('payment terms'),
      client: qdrant.client
    });
    expect(afterDeactivate).toHaveLength(0);

    // Deleting user A's doc-1 removes both v1 and v2 points
    await deleteDocumentVectors({
      userId: 'user-A',
      documentId: 'doc-1',
      client: qdrant.client
    });
    expect(
      await countDocumentVectors({
        userId: 'user-A',
        documentId: 'doc-1',
        client: qdrant.client
      })
    ).toBe(0);

    // User B's vectors remain untouched
    expect(
      await countDocumentVectors({
        userId: 'user-B',
        documentId: 'doc-2',
        client: qdrant.client
      })
    ).toBe(1);
  });

  it('throws QDRANT_DELETE_INCOMPLETE if vectors remain after delete', async () => {
    const stubbornClient = {
      delete: async () => ({ operation_id: 1, status: 'completed' }),
      count: async () => ({ count: 2 })
    } as unknown as QdrantClientLike;

    await expect(
      deleteDocumentVectors({ userId: 'u1', documentId: 'd1', client: stubbornClient })
    ).rejects.toBeInstanceOf(ApiError);
  });
});
