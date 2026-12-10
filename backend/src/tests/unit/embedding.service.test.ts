import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  generateEmbeddings,
  setOpenAIClientForTesting,
  type EmbeddingClientLike
} from '../../services/embedding.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { deterministicMockVector } from '../helpers/mockClients.js';

describe('embedding.service - generateEmbeddings', () => {
  afterEach(() => {
    setOpenAIClientForTesting(null);
  });

  it('batches requests according to batchSize and deduplicates identical texts', async () => {
    const calls: string[][] = [];
    const mockClient: EmbeddingClientLike = {
      embeddings: {
        async create({ input }) {
          calls.push(input);
          return {
            data: input.map((text, index) => ({
              index,
              embedding: deterministicMockVector(text, 1536)
            }))
          };
        }
      }
    };

    const inputs = [
      'Clause A: Confidential',
      'Clause B: Payment due in 30 days',
      'Clause A: Confidential', // duplicate
      'Clause C: Jurisdiction',
      'Clause D: Termination'
    ];

    const vectors = await generateEmbeddings(inputs, {
      batchSize: 2,
      dimensions: 1536,
      client: mockClient
    });

    expect(vectors).toHaveLength(5);
    expect(vectors[0]).toEqual(vectors[2]);
    // 4 unique strings with batchSize=2 -> 2 API calls (instead of 3 without dedup)
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveLength(2);
    expect(calls[1]).toHaveLength(2);
  });

  it('retries on 429 rate-limit and 503 transient errors and succeeds', async () => {
    let attempt = 0;
    const mockClient: EmbeddingClientLike = {
      embeddings: {
        async create({ input }) {
          attempt++;
          if (attempt === 1) {
            throw Object.assign(new Error('Rate limit reached'), { status: 429 });
          }
          if (attempt === 2) {
            throw Object.assign(new Error('Service unavailable'), { status: 503 });
          }
          return {
            data: input.map((text, index) => ({
              index,
              embedding: deterministicMockVector(text, 1536)
            }))
          };
        }
      }
    };

    const vectors = await generateEmbeddings(['Test retry chunk'], {
      maxRetries: 3,
      baseDelayMs: 5,
      client: mockClient
    });

    expect(attempt).toBe(3);
    expect(vectors).toHaveLength(1);
    expect(vectors[0]).toHaveLength(1536);
  });

  it('fails fast on non-retryable 401 errors and exhausts retries on persistent 429', async () => {
    const createSpy = vi.fn().mockRejectedValue(Object.assign(new Error('Invalid API key'), { status: 401 }));
    const authFailClient: EmbeddingClientLike = {
      embeddings: { create: createSpy }
    };

    await expect(
      generateEmbeddings(['hello'], { maxRetries: 3, baseDelayMs: 5, client: authFailClient })
    ).rejects.toMatchObject({ statusCode: 401, code: 'EMBEDDING_FAILED' });
    expect(createSpy).toHaveBeenCalledTimes(1);

    const rateLimitSpy = vi.fn().mockRejectedValue(Object.assign(new Error('Rate limited'), { status: 429 }));
    const rateLimitClient: EmbeddingClientLike = {
      embeddings: { create: rateLimitSpy }
    };

    await expect(
      generateEmbeddings(['hello'], { maxRetries: 2, baseDelayMs: 5, client: rateLimitClient })
    ).rejects.toMatchObject({ statusCode: 429, code: 'EMBEDDING_RATE_LIMITED' });
    expect(rateLimitSpy).toHaveBeenCalledTimes(3);
  });

  it('throws EMBEDDING_DIMENSION_MISMATCH if returned vector size differs from config', async () => {
    const badClient: EmbeddingClientLike = {
      embeddings: {
        async create({ input }) {
          return {
            data: input.map((_, index) => ({
              index,
              embedding: [0.1, 0.2, 0.3] // wrong dimensions
            }))
          };
        }
      }
    };

    await expect(
      generateEmbeddings(['hello'], { dimensions: 1536, maxRetries: 0, client: badClient })
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('throws OPENAI_NOT_CONFIGURED when no API key or test client is provided', async () => {
    const prevKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      setOpenAIClientForTesting(null);
      await expect(generateEmbeddings(['hello'])).rejects.toMatchObject({
        code: 'OPENAI_NOT_CONFIGURED'
      });
    } finally {
      if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
    }
  });
});
