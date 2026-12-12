import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ensureVectorIndex,
  getVectorIndexDefinition,
  VECTOR_FIELD_PATH,
  VECTOR_INDEX_NAME,
  VECTOR_SIMILARITY
} from '../../config/vectorIndex.js';
import { DocumentChunkModel } from '../../models/DocumentChunk.js';
import {
  buildDeterministicPointId,
  buildVectorSearchPipeline,
  countDocumentVectors,
  deleteDocumentVectors,
  searchActiveUserVectors,
  setVersionActiveState,
  upsertDocumentVectors
} from '../../services/vector.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { deterministicMockVector } from '../helpers/mockClients.js';

let mongod: MongoMemoryServer;

describe('vector.service & MongoDB Atlas Vector Search config', () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    await DocumentChunkModel.deleteMany({});
  });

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

  it('defines the expected Atlas Vector Search index configuration', () => {
    const def = getVectorIndexDefinition(1536);

    expect(def.name).toBe(VECTOR_INDEX_NAME);
    expect(def.name).toBe('virallens_vector_index');
    expect(def.type).toBe('vectorSearch');
    expect(def.definition.fields).toEqual([
      {
        type: 'vector',
        path: VECTOR_FIELD_PATH,
        numDimensions: 1536,
        similarity: VECTOR_SIMILARITY
      },
      { type: 'filter', path: 'userId' },
      { type: 'filter', path: 'documentId' },
      { type: 'filter', path: 'documentVersion' },
      { type: 'filter', path: 'isActiveVersion' }
    ]);
  });

  it('builds a $vectorSearch aggregation pipeline with mandatory tenant and active-version filters', () => {
    const queryVector = deterministicMockVector('payment terms');
    const pipeline = buildVectorSearchPipeline({
      userId: 'user-A',
      queryVector,
      documentIds: ['doc-1', 'doc-2'],
      limit: 8,
      scoreThreshold: 0.25
    });

    expect(pipeline[0]).toEqual({
      $vectorSearch: {
        index: 'virallens_vector_index',
        path: 'embedding',
        queryVector,
        numCandidates: 80,
        limit: 8,
        filter: {
          userId: 'user-A',
          isActiveVersion: true,
          documentId: { $in: ['doc-1', 'doc-2'] }
        }
      }
    });
    expect(pipeline[1]).toEqual({ $addFields: { score: { $meta: 'vectorSearchScore' } } });
    expect(pipeline[2]).toEqual({ $match: { score: { $gte: 0.25 } } });
  });

  it('skips ensureVectorIndex gracefully on standalone mongod without crashing', async () => {
    const result = await ensureVectorIndex(1536);
    expect(result).toBe('skipped');
  });

  it('polls listSearchIndexes until queryable and handles failed, timeout, and permission-denied states', async () => {
    // 1. Creates index when missing and waits until queryable: true
    let listCalls = 0;
    const pollingCollection = {
      listSearchIndexes: () => ({
        toArray: async () => {
          listCalls++;
          if (listCalls === 1) return [];
          if (listCalls === 2) return [{ name: 'virallens_vector_index', status: 'PENDING', queryable: false }];
          return [{ name: 'virallens_vector_index', status: 'READY', queryable: true }];
        }
      }),
      createSearchIndex: async () => 'virallens_vector_index'
    };

    const readyStatus = await ensureVectorIndex({
      collection: pollingCollection,
      ensureCollectionFn: async () => undefined,
      pollIntervalMs: 5,
      timeoutMs: 500
    });
    expect(readyStatus).toBe('ready');
    expect(listCalls).toBe(3);

    // 2. Returns building when timeout expires before queryable: true
    const slowCollection = {
      listSearchIndexes: () => ({
        toArray: async () => [{ name: 'virallens_vector_index', status: 'BUILDING', queryable: false }]
      }),
      createSearchIndex: async () => 'virallens_vector_index'
    };
    const buildingStatus = await ensureVectorIndex({
      collection: slowCollection,
      ensureCollectionFn: async () => undefined,
      pollIntervalMs: 5,
      timeoutMs: 15
    });
    expect(buildingStatus).toBe('building');

    // 3. Returns failed when Atlas reports FAILED
    const failedCollection = {
      listSearchIndexes: () => ({
        toArray: async () => [{ name: 'virallens_vector_index', status: 'FAILED', queryable: false }]
      }),
      createSearchIndex: async () => 'virallens_vector_index'
    };
    const failedStatus = await ensureVectorIndex({
      collection: failedCollection,
      ensureCollectionFn: async () => undefined
    });
    expect(failedStatus).toBe('failed');

    // 4. Returns permission_denied on code 13 Unauthorized
    const unauthorizedCollection = {
      listSearchIndexes: () => ({
        toArray: async () => {
          throw Object.assign(new Error('not authorized on virallens to execute command'), { code: 13 });
        }
      }),
      createSearchIndex: async () => 'virallens_vector_index'
    };
    const permStatus = await ensureVectorIndex({
      collection: unauthorizedCollection,
      ensureCollectionFn: async () => undefined
    });
    expect(permStatus).toBe('permission_denied');

    // 5. Handles STALE state (polls if not queryable, returns ready once queryable)
    let staleCalls = 0;
    const staleCollection = {
      listSearchIndexes: () => ({
        toArray: async () => {
          staleCalls++;
          if (staleCalls === 1) {
            return [{ name: 'virallens_vector_index', status: 'STALE', queryable: false }];
          }
          return [{ name: 'virallens_vector_index', status: 'STALE', queryable: true }];
        }
      }),
      createSearchIndex: async () => 'virallens_vector_index'
    };
    const staleStatus = await ensureVectorIndex({
      collection: staleCollection,
      ensureCollectionFn: async () => undefined,
      pollIntervalMs: 5,
      timeoutMs: 200
    });
    expect(staleStatus).toBe('ready');
    expect(staleCalls).toBe(2);
  });

  it('rejects mismatched query vector dimensions in searchActiveUserVectors', async () => {
    await expect(
      searchActiveUserVectors({
        userId: 'user-A',
        queryVector: [0.1, 0.2, 0.3]
      })
    ).rejects.toMatchObject({ code: 'VECTOR_DIMENSION_MISMATCH' });
  });

  it('rejects mismatched vector dimensions on upsert', async () => {
    await expect(
      upsertDocumentVectors({
        chunks: [
          {
            userId: 'user-A',
            documentId: 'doc-1',
            documentVersion: 1,
            pageNumber: 1,
            chunkIndex: 0,
            text: 'sample text',
            hasTable: false
          }
        ],
        documentName: 'sample.pdf',
        embeddings: [[0.1, 0.2, 0.3]],
        isActiveVersion: true
      })
    ).rejects.toMatchObject({ code: 'VECTOR_DIMENSION_MISMATCH' });
  });

  it('surfaces VECTOR_STORE_ERROR when Atlas $vectorSearch runner fails', async () => {
    await expect(
      searchActiveUserVectors({
        userId: 'user-A',
        queryVector: deterministicMockVector('test'),
        vectorSearchRunner: async () => {
          throw new Error('Atlas vector index unavailable');
        }
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'VECTOR_STORE_ERROR'
    });
  });

  it('stores chunks in MongoDB and enforces userId, isActiveVersion, and documentIds filtering', async () => {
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

    await upsertDocumentVectors({
      chunks: [chunks[0]],
      documentName: 'contract.pdf',
      embeddings: [deterministicMockVector(chunks[0].text)],
      isActiveVersion: false
    });
    await upsertDocumentVectors({
      chunks: [chunks[1]],
      documentName: 'contract.pdf',
      embeddings: [deterministicMockVector(chunks[1].text)],
      isActiveVersion: true
    });
    await upsertDocumentVectors({
      chunks: [chunks[2]],
      documentName: 'merger.pdf',
      embeddings: [deterministicMockVector(chunks[2].text)],
      isActiveVersion: true
    });

    // Re-upserting the same chunk overwrites deterministically without duplicating
    await upsertDocumentVectors({
      chunks: [chunks[1]],
      documentName: 'contract.pdf',
      embeddings: [deterministicMockVector(chunks[1].text)],
      isActiveVersion: true
    });
    expect(await DocumentChunkModel.countDocuments({ documentId: 'doc-1', documentVersion: 2 })).toBe(1);

    const userAHits = await searchActiveUserVectors({
      userId: 'user-A',
      queryVector: deterministicMockVector('payment terms')
    });

    expect(userAHits).toHaveLength(1);
    expect(userAHits[0].payload.documentVersion).toBe(2);
    expect(userAHits[0].payload.userId).toBe('user-A');
    expect(userAHits[0].payload.pageNumber).toBe(2);

    // Filtering User A query to User B's documentId returns zero hits
    const crossTenantHits = await searchActiveUserVectors({
      userId: 'user-A',
      documentIds: ['doc-2'],
      queryVector: deterministicMockVector('secret merger')
    });
    expect(crossTenantHits).toHaveLength(0);

    // Deactivating doc-1 v2 removes it from active search
    await setVersionActiveState({
      userId: 'user-A',
      documentId: 'doc-1',
      documentVersion: 2,
      isActiveVersion: false
    });
    const afterDeactivate = await searchActiveUserVectors({
      userId: 'user-A',
      queryVector: deterministicMockVector('payment terms')
    });
    expect(afterDeactivate).toHaveLength(0);

    // Deleting user A's doc-1 removes both v1 and v2 chunks
    await deleteDocumentVectors({
      userId: 'user-A',
      documentId: 'doc-1'
    });
    expect(
      await countDocumentVectors({
        userId: 'user-A',
        documentId: 'doc-1'
      })
    ).toBe(0);

    // User B's vectors remain untouched
    expect(
      await countDocumentVectors({
        userId: 'user-B',
        documentId: 'doc-2'
      })
    ).toBe(1);
  });

  it('throws ApiError when vectorSearchRunner returns unexpected failure', async () => {
    await expect(
      searchActiveUserVectors({
        userId: 'u1',
        queryVector: deterministicMockVector('hello'),
        vectorSearchRunner: async () => {
          throw new ApiError(503, 'Simulated search failure', 'VECTOR_STORE_ERROR');
        }
      })
    ).rejects.toBeInstanceOf(ApiError);
  });
});
