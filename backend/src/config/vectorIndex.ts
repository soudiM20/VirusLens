import { DocumentChunkModel } from '../models/DocumentChunk.js';
import { logger } from '../utils/logger.js';
import { env } from './env.js';

export const VECTOR_INDEX_NAME = 'virallens_vector_index';
export const VECTOR_FIELD_PATH = 'embedding';
export const VECTOR_SIMILARITY = 'cosine' as const;

export type EnsureVectorIndexStatus =
  | 'ready'
  | 'building'
  | 'failed'
  | 'permission_denied'
  | 'skipped';

export interface AtlasVectorSearchIndexDefinition {
  name: string;
  type: 'vectorSearch';
  definition: {
    fields: Array<
      | {
          type: 'vector';
          path: string;
          numDimensions: number;
          similarity: 'cosine' | 'euclidean' | 'dotProduct';
        }
      | {
          type: 'filter';
          path: string;
        }
    >;
  };
}

export interface SearchIndexInfo {
  name?: string;
  status?: string;
  queryable?: boolean;
}

export interface SearchIndexCollectionLike {
  listSearchIndexes(name?: string): { toArray(): Promise<SearchIndexInfo[]> };
  createSearchIndex(description: AtlasVectorSearchIndexDefinition): Promise<string>;
}

export interface EnsureVectorIndexOptions {
  dimensions?: number;
  waitForQueryable?: boolean;
  timeoutMs?: number;
  pollIntervalMs?: number;
  collection?: SearchIndexCollectionLike;
  ensureCollectionFn?: () => Promise<unknown>;
}

export function getVectorIndexDefinition(
  dimensions: number = env.EMBEDDING_DIMENSIONS
): AtlasVectorSearchIndexDefinition {
  return {
    name: VECTOR_INDEX_NAME,
    type: 'vectorSearch',
    definition: {
      fields: [
        {
          type: 'vector',
          path: VECTOR_FIELD_PATH,
          numDimensions: dimensions,
          similarity: VECTOR_SIMILARITY
        },
        { type: 'filter', path: 'userId' },
        { type: 'filter', path: 'documentId' },
        { type: 'filter', path: 'documentVersion' },
        { type: 'filter', path: 'isActiveVersion' }
      ]
    }
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIndexStale(info: SearchIndexInfo): boolean {
  return info.status?.toUpperCase() === 'STALE';
}

function isIndexQueryable(info: SearchIndexInfo): boolean {
  if (info.queryable === true) return true;
  if (info.status?.toUpperCase() === 'READY' && info.queryable !== false) return true;
  return false;
}

function isIndexFailed(info: SearchIndexInfo): boolean {
  return info.status?.toUpperCase() === 'FAILED';
}

function getMongoErrorCode(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'number' ? code : undefined;
  }
  return undefined;
}

function isPermissionError(error: unknown): boolean {
  const code = getMongoErrorCode(error);
  if (code === 13 || code === 8000) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    msg.includes('not authorized') ||
    msg.includes('unauthorized') ||
    msg.includes('permission')
  );
}

function isUnsupportedSearchIndexError(error: unknown): boolean {
  const code = getMongoErrorCode(error);
  if (code === 59 || code === 115) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    msg.includes('command not found') ||
    msg.includes('no such command') ||
    msg.includes('not supported') ||
    msg.includes('atlas') ||
    msg.includes('mongot')
  );
}

/**
 * Ensures the `documentchunks` collection exists, idempotently creates
 * `virallens_vector_index` if missing, and polls `listSearchIndexes()` until
 * the index is queryable (never reporting ready merely because `createSearchIndex()` returned).
 */
export async function ensureVectorIndex(
  optionsOrDimensions: number | EnsureVectorIndexOptions = {}
): Promise<EnsureVectorIndexStatus> {
  const opts: EnsureVectorIndexOptions =
    typeof optionsOrDimensions === 'number'
      ? { dimensions: optionsOrDimensions }
      : optionsOrDimensions;

  const dimensions = opts.dimensions ?? env.EMBEDDING_DIMENSIONS;
  const waitForQueryable = opts.waitForQueryable ?? true;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const pollIntervalMs = opts.pollIntervalMs ?? 2_000;
  const collection: SearchIndexCollectionLike =
    opts.collection ?? (DocumentChunkModel.collection as unknown as SearchIndexCollectionLike);
  const ensureCollection =
    opts.ensureCollectionFn ??
    (() =>
      DocumentChunkModel.createCollection().catch((err) => {
        if (getMongoErrorCode(err) === 48) return; // NamespaceExists
        throw err;
      }));

  try {
    await ensureCollection();

    let indexes = await collection.listSearchIndexes(VECTOR_INDEX_NAME).toArray();

    if (indexes.length === 0) {
      const indexDef = getVectorIndexDefinition(dimensions);
      await collection.createSearchIndex(indexDef);
      logger.info('Submitted MongoDB Atlas Vector Search index creation; verifying readiness', {
        indexName: VECTOR_INDEX_NAME,
        dimensions,
        similarity: VECTOR_SIMILARITY
      });
      indexes = await collection.listSearchIndexes(VECTOR_INDEX_NAME).toArray();
    }

    const current = indexes[0];
    if (current) {
      if (isIndexFailed(current)) {
        logger.error('MongoDB Atlas Vector Search index build failed', {
          indexName: VECTOR_INDEX_NAME,
          status: current.status
        });
        return 'failed';
      }
      if (isIndexStale(current)) {
        logger.warn('MongoDB Atlas Vector Search index is STALE; verifying queryability', {
          indexName: VECTOR_INDEX_NAME,
          queryable: current.queryable
        });
      }
      if (isIndexQueryable(current)) {
        return 'ready';
      }
    }

    if (!waitForQueryable) {
      return 'building';
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs);
      const polled = await collection.listSearchIndexes(VECTOR_INDEX_NAME).toArray();
      const entry = polled[0];
      if (!entry) continue;

      if (isIndexFailed(entry)) {
        logger.error('MongoDB Atlas Vector Search index build failed while polling', {
          indexName: VECTOR_INDEX_NAME,
          status: entry.status
        });
        return 'failed';
      }

      if (isIndexStale(entry)) {
        logger.warn('MongoDB Atlas Vector Search index is STALE while polling', {
          indexName: VECTOR_INDEX_NAME,
          queryable: entry.queryable
        });
      }

      if (isIndexQueryable(entry)) {
        logger.info('MongoDB Atlas Vector Search index is now queryable', {
          indexName: VECTOR_INDEX_NAME
        });
        return 'ready';
      }
    }

    logger.warn(
      'Timed out waiting for MongoDB Atlas Vector Search index to become queryable; queries may fail until indexing completes',
      {
        indexName: VECTOR_INDEX_NAME,
        timeoutMs
      }
    );
    return 'building';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isPermissionError(error)) {
      logger.warn(
        'Insufficient MongoDB Atlas permissions to manage Vector Search index; create virallens_vector_index manually in Atlas UI',
        {
          indexName: VECTOR_INDEX_NAME,
          reason: message
        }
      );
      return 'permission_denied';
    }

    if (isUnsupportedSearchIndexError(error)) {
      logger.warn(
        'MongoDB Atlas Vector Search index auto-creation skipped (non-Atlas or local mongod deployment)',
        {
          indexName: VECTOR_INDEX_NAME,
          reason: message
        }
      );
      return 'skipped';
    }

    logger.error('MongoDB Atlas Vector Search index verification failed', {
      indexName: VECTOR_INDEX_NAME,
      reason: message
    });
    return 'failed';
  }
}
