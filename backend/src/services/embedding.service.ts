import crypto from 'node:crypto';
import OpenAI from 'openai';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

export interface EmbeddingClientLike {
  embeddings: {
    create(params: {
      model: string;
      input: string[];
      dimensions?: number;
    }): Promise<{
      data: Array<{ index: number; embedding: number[] }>;
    }>;
  };
}

export interface GenerateEmbeddingsOptions {
  batchSize?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  model?: string;
  dimensions?: number;
  client?: EmbeddingClientLike;
}

let cachedOpenAIClient: EmbeddingClientLike | null = null;

export function getOpenAIClient(): EmbeddingClientLike {
  if (!cachedOpenAIClient) {
    const apiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new ApiError(
        503,
        'OpenAI API key is not configured on the server',
        'OPENAI_NOT_CONFIGURED'
      );
    }
    cachedOpenAIClient = new OpenAI({
      apiKey,
      maxRetries: 0 // We manage retries explicitly with rate-limit backoff
    });
  }
  return cachedOpenAIClient;
}

export function setOpenAIClientForTesting(client: EmbeddingClientLike | null): void {
  cachedOpenAIClient = client;
}

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    if ('status' in error && typeof (error as { status: unknown }).status === 'number') {
      return (error as { status: number }).status;
    }
    if (
      'statusCode' in error &&
      typeof (error as { statusCode: unknown }).statusCode === 'number'
    ) {
      return (error as { statusCode: number }).statusCode;
    }
  }
  return undefined;
}

function getRetryAfterMs(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'headers' in error) {
    const headers = (error as { headers?: Record<string, string> | { get?: (k: string) => string | null } }).headers;
    const raw =
      typeof headers?.get === 'function'
        ? headers.get('retry-after')
        : (headers as Record<string, string> | undefined)?.['retry-after'];
    if (raw) {
      const seconds = Number(raw);
      if (!Number.isNaN(seconds) && seconds >= 0) {
        return Math.ceil(seconds * 1000);
      }
    }
  }
  return null;
}

function isRetryableError(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status !== undefined) {
    return status === 429 || status === 408 || status === 409 || status >= 500;
  }

  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('timeout') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout') ||
      msg.includes('network') ||
      msg.includes('rate limit')
    );
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedBatchWithRetry(
  client: EmbeddingClientLike,
  batch: string[],
  model: string,
  dimensions: number,
  maxRetries: number,
  baseDelayMs: number
): Promise<number[][]> {
  let attempt = 0;

  while (true) {
    try {
      const response = await client.embeddings.create({
        model,
        input: batch,
        ...(model.startsWith('text-embedding-3') ? { dimensions } : {})
      });

      const sorted = [...response.data].sort((a, b) => a.index - b.index);
      if (sorted.length !== batch.length) {
        throw new ApiError(
          502,
          `Embedding count mismatch: expected ${batch.length}, received ${sorted.length}`,
          'EMBEDDING_COUNT_MISMATCH'
        );
      }

      for (const item of sorted) {
        if (!Array.isArray(item.embedding) || item.embedding.length !== dimensions) {
          throw new ApiError(
            502,
            `Embedding vector dimension mismatch: expected ${dimensions}, received ${item.embedding?.length ?? 0}`,
            'EMBEDDING_DIMENSION_MISMATCH'
          );
        }
      }

      return sorted.map((item) => item.embedding);
    } catch (error) {
      if (error instanceof ApiError && error.code.startsWith('EMBEDDING_')) {
        throw error;
      }

      const status = getHttpStatus(error);
      if (attempt < maxRetries && isRetryableError(error)) {
        const retryAfter = getRetryAfterMs(error);
        const exponential = baseDelayMs * Math.pow(2, attempt);
        const jitter = Math.floor(Math.random() * Math.max(10, baseDelayMs * 0.25));
        const waitMs = retryAfter ?? exponential + jitter;
        attempt++;
        logger.warn('Retrying OpenAI embeddings request', { attempt, status, waitMs });
        await sleep(waitMs);
        continue;
      }

      const message = error instanceof Error ? error.message : 'OpenAI embedding request failed';
      throw new ApiError(
        status && status >= 400 && status < 500 ? status : 502,
        `Embedding generation failed: ${message}`,
        status === 429 ? 'EMBEDDING_RATE_LIMITED' : 'EMBEDDING_FAILED'
      );
    }
  }
}

/**
 * Generates embeddings for an array of texts with batching, intra-run deduplication,
 * dimension verification, and exponential-backoff retries on rate limits/transient errors.
 */
export async function generateEmbeddings(
  texts: string[],
  options: GenerateEmbeddingsOptions = {}
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const batchSize = options.batchSize ?? env.EMBEDDING_BATCH_SIZE;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const model = options.model ?? env.OPENAI_EMBEDDING_MODEL;
  const dimensions = options.dimensions ?? env.EMBEDDING_DIMENSIONS;

  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new ApiError(500, 'batchSize must be a positive integer', 'INVALID_EMBEDDING_CONFIG');
  }

  const client = options.client ?? getOpenAIClient();

  // Deduplicate identical texts within this run so repeated content is embedded only once
  const uniqueHashes: string[] = [];
  const uniqueTexts: string[] = [];
  const hashToUniqueIdx = new Map<string, number>();
  const inputToUniqueIdx: number[] = [];

  for (const text of texts) {
    const hash = sha256Text(text);
    let idx = hashToUniqueIdx.get(hash);
    if (idx === undefined) {
      idx = uniqueTexts.length;
      hashToUniqueIdx.set(hash, idx);
      uniqueHashes.push(hash);
      uniqueTexts.push(text);
    }
    inputToUniqueIdx.push(idx);
  }

  const uniqueEmbeddings: number[][] = new Array(uniqueTexts.length);
  for (let start = 0; start < uniqueTexts.length; start += batchSize) {
    const batch = uniqueTexts.slice(start, start + batchSize);
    const batchVectors = await embedBatchWithRetry(
      client,
      batch,
      model,
      dimensions,
      maxRetries,
      baseDelayMs
    );
    for (let i = 0; i < batchVectors.length; i++) {
      uniqueEmbeddings[start + i] = batchVectors[i];
    }
  }

  return inputToUniqueIdx.map((idx) => uniqueEmbeddings[idx]);
}
