import crypto from 'node:crypto';
import type { PipelineStage } from 'mongoose';
import { env } from '../config/env.js';
import { VECTOR_FIELD_PATH, VECTOR_INDEX_NAME } from '../config/vectorIndex.js';
import { DocumentChunkModel } from '../models/DocumentChunk.js';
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
}

export interface VectorSearchHit {
  pointId: string;
  score: number;
  payload: VectorChunkPayload;
}

export interface VectorSearchAggregateRow extends VectorChunkPayload {
  pointId: string;
  score: number;
}

export type VectorSearchRunner = (
  pipeline: PipelineStage[]
) => Promise<VectorSearchAggregateRow[]>;

export interface SearchUserVectorsInput {
  userId: string;
  queryVector: number[];
  documentIds?: string[];
  limit?: number;
  scoreThreshold?: number;
  indexName?: string;
  vectorSearchRunner?: VectorSearchRunner;
}

let testVectorSearchRunner: VectorSearchRunner | null = null;

export function setVectorSearchRunnerForTesting(runner: VectorSearchRunner | null): void {
  testVectorSearchRunner = runner;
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

function wrapVectorError(action: string, error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const message = error instanceof Error ? error.message : 'MongoDB vector operation failed';
  return new ApiError(503, `Vector store ${action} failed: ${message}`, 'VECTOR_STORE_ERROR');
}

function isUnsupportedVectorSearchStageError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('unrecognized pipeline stage name') ||
    msg.includes('$vectorsearch') ||
    msg.includes('atlas search') ||
    msg.includes('not supported')
  );
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function buildVectorSearchPipeline(params: {
  userId: string;
  queryVector: number[];
  documentIds?: string[];
  limit: number;
  scoreThreshold?: number;
  indexName?: string;
}): PipelineStage[] {
  const {
    userId,
    queryVector,
    documentIds,
    limit,
    scoreThreshold,
    indexName = VECTOR_INDEX_NAME
  } = params;

  const filter: Record<string, unknown> = {
    userId: params.userId,
    isActiveVersion: true
  };

  if (documentIds && documentIds.length > 0) {
    filter.documentId = { $in: documentIds };
  }

  const pipeline: PipelineStage[] = [
    {
      $vectorSearch: {
        index: indexName,
        path: VECTOR_FIELD_PATH,
        queryVector,
        numCandidates: Math.min(10000, Math.max(limit * 10, 50)),
        limit,
        filter
      }
    } as unknown as PipelineStage,
    {
      $addFields: {
        score: { $meta: 'vectorSearchScore' }
      }
    }
  ];

  if (scoreThreshold !== undefined) {
    pipeline.push({
      $match: {
        score: { $gte: scoreThreshold }
      }
    });
  }

  pipeline.push({
    $project: {
      _id: 0,
      pointId: 1,
      userId: 1,
      documentId: 1,
      documentName: 1,
      documentVersion: 1,
      isActiveVersion: 1,
      pageNumber: 1,
      chunkIndex: 1,
      hasTable: 1,
      text: 1,
      score: 1
    }
  });

  return pipeline;
}

export async function upsertDocumentVectors(params: {
  chunks: DocumentChunk[];
  documentName: string;
  embeddings: number[][];
  isActiveVersion: boolean;
  batchSize?: number;
}): Promise<string[]> {
  const { chunks, documentName, embeddings, isActiveVersion, batchSize = 100 } = params;

  if (chunks.length !== embeddings.length) {
    throw new ApiError(
      500,
      'Chunk count and embedding count must match before vector upsert',
      'VECTOR_UPSERT_MISMATCH'
    );
  }

  if (chunks.length === 0) {
    return [];
  }

  const expectedDimensions = env.EMBEDDING_DIMENSIONS;
  for (const vec of embeddings) {
    if (!Array.isArray(vec) || vec.length !== expectedDimensions) {
      throw new ApiError(
        500,
        `Vector dimension mismatch: expected ${expectedDimensions}, received ${vec?.length ?? 0}`,
        'VECTOR_DIMENSION_MISMATCH'
      );
    }
  }

  const pointIds: string[] = [];

  try {
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      const ops = slice.map((chunk, offset) => {
        const pointId = buildDeterministicPointId(
          chunk.documentId,
          chunk.documentVersion,
          chunk.chunkIndex
        );
        pointIds.push(pointId);

        return {
          updateOne: {
            filter: { pointId },
            update: {
              $set: {
                pointId,
                userId: chunk.userId,
                documentId: chunk.documentId,
                documentName,
                documentVersion: chunk.documentVersion,
                isActiveVersion,
                pageNumber: chunk.pageNumber,
                chunkIndex: chunk.chunkIndex,
                hasTable: chunk.hasTable,
                text: chunk.text,
                embedding: embeddings[i + offset]
              }
            },
            upsert: true
          }
        };
      });

      await DocumentChunkModel.bulkWrite(ops, { ordered: false });
    }

    return pointIds;
  } catch (error) {
    throw wrapVectorError('upsert', error);
  }
}

export async function setVersionActiveState(params: {
  userId: string;
  documentId: string;
  documentVersion: number;
  isActiveVersion: boolean;
}): Promise<void> {
  const { userId, documentId, documentVersion, isActiveVersion } = params;

  try {
    await DocumentChunkModel.updateMany(
      { userId, documentId, documentVersion },
      { $set: { isActiveVersion } }
    );
  } catch (error) {
    throw wrapVectorError('setVersionActiveState', error);
  }
}

export async function deleteVersionVectors(params: {
  userId: string;
  documentId: string;
  documentVersion: number;
}): Promise<void> {
  const { userId, documentId, documentVersion } = params;

  try {
    await DocumentChunkModel.deleteMany({ userId, documentId, documentVersion });
  } catch (error) {
    throw wrapVectorError('deleteVersionVectors', error);
  }
}

export async function countDocumentVectors(params: {
  userId: string;
  documentId: string;
  documentVersion?: number;
}): Promise<number> {
  const { userId, documentId, documentVersion } = params;

  const filter: Record<string, unknown> = {
    userId,
    documentId
  };
  if (documentVersion !== undefined) {
    filter.documentVersion = documentVersion;
  }

  try {
    return await DocumentChunkModel.countDocuments(filter);
  } catch (error) {
    throw wrapVectorError('countDocumentVectors', error);
  }
}

export async function deleteDocumentVectors(params: {
  userId: string;
  documentId: string;
}): Promise<void> {
  const { userId, documentId } = params;

  try {
    await DocumentChunkModel.deleteMany({ userId, documentId });

    const remaining = await countDocumentVectors({ userId, documentId });
    if (remaining > 0) {
      throw new ApiError(
        500,
        `Orphaned vectors remained after deletion (${remaining})`,
        'VECTOR_DELETE_INCOMPLETE'
      );
    }
  } catch (error) {
    throw wrapVectorError('deleteDocumentVectors', error);
  }
}

async function searchInMemoryMongoForTest(params: {
  userId: string;
  queryVector: number[];
  documentIds?: string[];
  limit: number;
  scoreThreshold?: number;
}): Promise<VectorSearchAggregateRow[]> {
  const filter: Record<string, unknown> = {
    userId: params.userId,
    isActiveVersion: true
  };
  if (params.documentIds && params.documentIds.length > 0) {
    filter.documentId = { $in: params.documentIds };
  }

  const docs = await DocumentChunkModel.find(filter).lean();

  const scored = docs
    .map((doc) => {
      // Atlas cosine vectorSearchScore maps [-1, 1] to (1 + cosine) / 2
      const cosine = cosineSimilarity(params.queryVector, doc.embedding);
      const score = (1 + cosine) / 2;
      return {
        pointId: doc.pointId,
        userId: doc.userId,
        documentId: doc.documentId,
        documentName: doc.documentName,
        documentVersion: doc.documentVersion,
        isActiveVersion: doc.isActiveVersion,
        pageNumber: doc.pageNumber,
        chunkIndex: doc.chunkIndex,
        hasTable: doc.hasTable,
        text: doc.text,
        score
      };
    })
    .filter((row) =>
      params.scoreThreshold !== undefined ? row.score >= params.scoreThreshold : true
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, params.limit);

  return scored;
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
    indexName = VECTOR_INDEX_NAME,
    vectorSearchRunner
  } = input;

  if (!userId) {
    throw new ApiError(400, 'userId is required for vector search', 'USER_ID_REQUIRED');
  }

  const expectedDimensions = env.EMBEDDING_DIMENSIONS;
  if (
    !Array.isArray(queryVector) ||
    queryVector.length !== expectedDimensions ||
    queryVector.some((v) => !Number.isFinite(v))
  ) {
    throw new ApiError(
      500,
      `Query vector dimension mismatch: expected ${expectedDimensions}, received ${Array.isArray(queryVector) ? queryVector.length : 0}`,
      'VECTOR_DIMENSION_MISMATCH'
    );
  }

  const pipeline = buildVectorSearchPipeline({
    userId,
    queryVector,
    documentIds,
    limit,
    scoreThreshold,
    indexName
  });

  const activeRunner = vectorSearchRunner ?? testVectorSearchRunner;

  try {
    let rows: VectorSearchAggregateRow[];

    if (activeRunner) {
      rows = await activeRunner(pipeline);
    } else {
      try {
        rows = await DocumentChunkModel.aggregate<VectorSearchAggregateRow>(pipeline);
      } catch (aggError) {
        if (
          process.env.NODE_ENV === 'test' &&
          isUnsupportedVectorSearchStageError(aggError)
        ) {
          rows = await searchInMemoryMongoForTest({
            userId,
            queryVector,
            documentIds,
            limit,
            scoreThreshold
          });
        } else {
          throw aggError;
        }
      }
    }

    return rows.map((row) => ({
      pointId: String(row.pointId),
      score: row.score,
      payload: {
        userId: row.userId,
        documentId: row.documentId,
        documentName: row.documentName,
        documentVersion: row.documentVersion,
        isActiveVersion: row.isActiveVersion,
        pageNumber: row.pageNumber,
        chunkIndex: row.chunkIndex,
        hasTable: row.hasTable,
        text: row.text
      }
    }));
  } catch (error) {
    throw wrapVectorError('query', error);
  }
}
