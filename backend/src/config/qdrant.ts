import { QdrantClient } from '@qdrant/js-client-rest';
import { env } from './env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

export type QdrantClientLike = Pick<
  QdrantClient,
  | 'collectionExists'
  | 'getCollection'
  | 'createCollection'
  | 'createPayloadIndex'
  | 'upsert'
  | 'setPayload'
  | 'delete'
  | 'count'
  | 'query'
  | 'getCollections'
>;

let cachedQdrantClient: QdrantClientLike | null = null;

export function getQdrantClient(): QdrantClientLike {
  if (!cachedQdrantClient) {
    const url = process.env.QDRANT_URL || env.QDRANT_URL;
    const apiKey = process.env.QDRANT_API_KEY ?? env.QDRANT_API_KEY;

    cachedQdrantClient = new QdrantClient({
      url,
      ...(apiKey ? { apiKey } : {}),
      timeout: 15000
    });
  }
  return cachedQdrantClient;
}

export function setQdrantClientForTesting(client: QdrantClientLike | null): void {
  cachedQdrantClient = client;
}

const PAYLOAD_INDEXES: Array<{
  field_name: string;
  field_schema: 'keyword' | 'integer' | 'bool';
}> = [
  { field_name: 'userId', field_schema: 'keyword' },
  { field_name: 'documentId', field_schema: 'keyword' },
  { field_name: 'documentVersion', field_schema: 'integer' },
  { field_name: 'isActiveVersion', field_schema: 'bool' },
  { field_name: 'pageNumber', field_schema: 'integer' }
];

function extractVectorSize(vectorsConfig: unknown): number | null {
  if (
    typeof vectorsConfig === 'object' &&
    vectorsConfig !== null &&
    'size' in vectorsConfig &&
    typeof (vectorsConfig as { size: unknown }).size === 'number'
  ) {
    return (vectorsConfig as { size: number }).size;
  }
  return null;
}

export async function ensureQdrantCollection(
  client: QdrantClientLike = getQdrantClient(),
  collectionName: string = env.QDRANT_COLLECTION,
  dimensions: number = env.EMBEDDING_DIMENSIONS
): Promise<void> {
  try {
    const { exists } = await client.collectionExists(collectionName);
    if (!exists) {
      await client.createCollection(collectionName, {
        vectors: {
          size: dimensions,
          distance: 'Cosine'
        }
      });
      logger.info('Created Qdrant collection', { collectionName, dimensions });
    } else {
      const info = await client.getCollection(collectionName);
      const existingSize = extractVectorSize(info.config?.params?.vectors);
      if (existingSize !== null && existingSize !== dimensions) {
        throw new ApiError(
          500,
          `Qdrant collection "${collectionName}" vector size (${existingSize}) does not match EMBEDDING_DIMENSIONS (${dimensions})`,
          'QDRANT_DIMENSION_MISMATCH'
        );
      }
    }

    for (const index of PAYLOAD_INDEXES) {
      await client.createPayloadIndex(collectionName, {
        field_name: index.field_name,
        field_schema: index.field_schema,
        wait: true
      });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error ? error.message : 'Qdrant initialization failed';
    throw new ApiError(503, `Qdrant error: ${message}`, 'QDRANT_UNAVAILABLE');
  }
}

export async function checkQdrantHealth(
  client: QdrantClientLike = getQdrantClient()
): Promise<'connected' | 'disconnected'> {
  try {
    await client.getCollections();
    return 'connected';
  } catch {
    return 'disconnected';
  }
}
