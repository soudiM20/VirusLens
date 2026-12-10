import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { getQdrantClient, type QdrantClientLike } from '../config/qdrant.js';
import { ApiError } from '../utils/ApiError.js';
import type { DocumentChunk } from './chunking.service.js';

// Fixed UUID v5 namespace for deterministic ViralLens chunk point IDs
const VIRALLENS_POINT_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

export interface VectorChunkPayload {
  userId: string;
  documentId: string;
  documentName: string;
  documentVersion: number;
  isActiveVersion: boolean;
  pageNumber: number;
  chunkIndex: number;
  hasTable: boolean;
  text: string;
  [key: string]: unknown;
}

export interface VectorSearchHit {
  pointId: string;
  score: number;
  payload: VectorChunkPayload;
}

export interface SearchUserVectorsInput {
  userId: string;
  queryVector: number[];
  documentIds?: string[];
  limit?: number;
  scoreThreshold?: number;
  client?: QdrantClientLike;
  collectionName?: string;
}

function uuidToBytes(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, '');
  return Buffer.from(hex, 'hex');
}

function bytesToUuid(buf: Buffer): string {
  const hex = buf.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32)
  ].join('-');
}

/**
 * Generates a deterministic RFC-4122 UUID v5 point ID from document, version, and chunkIndex.
 * Repeated retries overwrite the exact same point instead of duplicating vectors.
 */
export function buildDeterministicPointId(
  documentId: string,
  documentVersion: number,
  chunkIndex: number
): string {
  const name = `${documentId}:${documentVersion}:${chunkIndex}`;
  const hash = crypto
    .createHash('sha1')
    .update(uuidToBytes(VIRALLENS_POINT_NAMESPACE))
    .update(name, 'utf8')
    .digest();

  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC 4122
  return bytesToUuid(bytes);
}

function wrapQdrantError(action: string, error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const message = error instanceof Error ? error.message : 'Qdrant request failed';
  return new ApiError(503, `Qdrant ${action} failed: ${message}`, 'QDRANT_ERROR');
}

export async function upsertDocumentVectors(params: {
  chunks: DocumentChunk[];
  documentName: string;
  embeddings: number[][];
  isActiveVersion: boolean;
  batchSize?: number;
  client?: QdrantClientLike;
  collectionName?: string;
}): Promise<string[]> {
  const {
    chunks,
    documentName,
    embeddings,
    isActiveVersion,
    batchSize = 100,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = params;

  if (chunks.length !== embeddings.length) {
    throw new ApiError(
      500,
      'Chunk count and embedding count must match before Qdrant upsert',
      'VECTOR_UPSERT_MISMATCH'
    );
  }

  if (chunks.length === 0) {
    return [];
  }

  const pointIds: string[] = [];

  try {
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      const points = slice.map((chunk, offset) => {
        const id = buildDeterministicPointId(
          chunk.documentId,
          chunk.documentVersion,
          chunk.chunkIndex
        );
        pointIds.push(id);
        const payload: VectorChunkPayload = {
          userId: chunk.userId,
          documentId: chunk.documentId,
          documentName,
          documentVersion: chunk.documentVersion,
          isActiveVersion,
          pageNumber: chunk.pageNumber,
          chunkIndex: chunk.chunkIndex,
          hasTable: chunk.hasTable,
          text: chunk.text
        };
        return {
          id,
          vector: embeddings[i + offset],
          payload
        };
      });

      await client.upsert(collectionName, {
        wait: true,
        points
      });
    }

    return pointIds;
  } catch (error) {
    throw wrapQdrantError('upsert', error);
  }
}

export async function setVersionActiveState(params: {
  userId: string;
  documentId: string;
  documentVersion: number;
  isActiveVersion: boolean;
  client?: QdrantClientLike;
  collectionName?: string;
}): Promise<void> {
  const {
    userId,
    documentId,
    documentVersion,
    isActiveVersion,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = params;

  try {
    await client.setPayload(collectionName, {
      wait: true,
      payload: { isActiveVersion },
      filter: {
        must: [
          { key: 'userId', match: { value: userId } },
          { key: 'documentId', match: { value: documentId } },
          { key: 'documentVersion', match: { value: documentVersion } }
        ]
      }
    });
  } catch (error) {
    throw wrapQdrantError('setVersionActiveState', error);
  }
}

export async function deleteVersionVectors(params: {
  userId: string;
  documentId: string;
  documentVersion: number;
  client?: QdrantClientLike;
  collectionName?: string;
}): Promise<void> {
  const {
    userId,
    documentId,
    documentVersion,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = params;

  try {
    await client.delete(collectionName, {
      wait: true,
      filter: {
        must: [
          { key: 'userId', match: { value: userId } },
          { key: 'documentId', match: { value: documentId } },
          { key: 'documentVersion', match: { value: documentVersion } }
        ]
      }
    });
  } catch (error) {
    throw wrapQdrantError('deleteVersionVectors', error);
  }
}

export async function countDocumentVectors(params: {
  userId: string;
  documentId: string;
  documentVersion?: number;
  client?: QdrantClientLike;
  collectionName?: string;
}): Promise<number> {
  const {
    userId,
    documentId,
    documentVersion,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = params;

  const must: Array<{ key: string; match: { value: string | number } }> = [
    { key: 'userId', match: { value: userId } },
    { key: 'documentId', match: { value: documentId } }
  ];
  if (documentVersion !== undefined) {
    must.push({ key: 'documentVersion', match: { value: documentVersion } });
  }

  try {
    const result = await client.count(collectionName, {
      exact: true,
      filter: { must }
    });
    return result.count;
  } catch (error) {
    throw wrapQdrantError('countDocumentVectors', error);
  }
}

export async function deleteDocumentVectors(params: {
  userId: string;
  documentId: string;
  client?: QdrantClientLike;
  collectionName?: string;
}): Promise<void> {
  const {
    userId,
    documentId,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = params;

  try {
    await client.delete(collectionName, {
      wait: true,
      filter: {
        must: [
          { key: 'userId', match: { value: userId } },
          { key: 'documentId', match: { value: documentId } }
        ]
      }
    });

    const remaining = await countDocumentVectors({
      userId,
      documentId,
      client,
      collectionName
    });
    if (remaining > 0) {
      throw new ApiError(
        500,
        `Orphaned vectors remained after deletion (${remaining})`,
        'QDRANT_DELETE_INCOMPLETE'
      );
    }
  } catch (error) {
    throw wrapQdrantError('deleteDocumentVectors', error);
  }
}

export async function searchActiveUserVectors(
  input: SearchUserVectorsInput
): Promise<VectorSearchHit[]> {
  const {
    userId,
    queryVector,
    documentIds,
    limit = 8,
    scoreThreshold,
    client = getQdrantClient(),
    collectionName = env.QDRANT_COLLECTION
  } = input;

  if (!userId) {
    throw new ApiError(400, 'userId is required for vector search', 'USER_ID_REQUIRED');
  }

  const must: Array<Record<string, unknown>> = [
    { key: 'userId', match: { value: userId } },
    { key: 'isActiveVersion', match: { value: true } }
  ];

  if (documentIds && documentIds.length > 0) {
    must.push({ key: 'documentId', match: { any: documentIds } });
  }

  try {
    const result = await client.query(collectionName, {
      query: queryVector,
      filter: { must } as never,
      limit,
      ...(scoreThreshold !== undefined ? { score_threshold: scoreThreshold } : {}),
      with_payload: true
    });

    return result.points
      .filter((pt) => pt.payload !== null && pt.payload !== undefined)
      .map((pt) => ({
        pointId: String(pt.id),
        score: pt.score,
        payload: pt.payload as VectorChunkPayload
      }));
  } catch (error) {
    throw wrapQdrantError('query', error);
  }
}
