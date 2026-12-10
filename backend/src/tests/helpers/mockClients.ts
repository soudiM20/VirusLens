import type { QdrantClientLike } from '../../config/qdrant.js';
import type { EmbeddingClientLike } from '../../services/embedding.service.js';
import type { ChatCompletionClientLike } from '../../services/rag.service.js';

export function deterministicMockVector(text: string, dimensions = 1536): number[] {
  const vec = new Array<number>(dimensions).fill(0);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    vec[i % 16] += (code % 97) / 100;
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

export function createMockEmbeddingClient(dimensions = 1536): EmbeddingClientLike {
  return {
    embeddings: {
      async create({ input }) {
        return {
          data: input.map((text, index) => ({
            index,
            embedding: deterministicMockVector(text, dimensions)
          }))
        };
      }
    }
  };
}

export function createMockChatClient(
  handler: (params: {
    systemPrompt: string;
    userPrompt: string;
  }) => string | Promise<string>
): ChatCompletionClientLike {
  return {
    chat: {
      completions: {
        async create({ messages }) {
          const systemPrompt = messages.find((m) => m.role === 'system')?.content ?? '';
          const userPrompt = messages.find((m) => m.role === 'user')?.content ?? '';
          const content = await handler({ systemPrompt, userPrompt });
          return {
            choices: [{ message: { content } }]
          };
        }
      }
    }
  };
}

interface StoredPoint {
  id: string;
  vector: number[];
  payload: Record<string, unknown>;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function matchesFilter(
  payload: Record<string, unknown>,
  filter?: { must?: Array<Record<string, unknown>> }
): boolean {
  if (!filter?.must || filter.must.length === 0) return true;
  return filter.must.every((cond) => {
    const key = cond.key as string;
    const match = cond.match as { value?: unknown; any?: unknown[] } | undefined;
    if (!match) return true;
    const actual = payload[key];
    if ('value' in match) {
      return actual === match.value;
    }
    if ('any' in match && Array.isArray(match.any)) {
      return match.any.includes(actual);
    }
    return true;
  });
}

export class InMemoryQdrantMock {
  public collections = new Map<string, { size: number; points: Map<string, StoredPoint> }>();
  public payloadIndexes = new Map<string, Set<string>>();

  public readonly client: QdrantClientLike = {
    collectionExists: async (name: string) => ({ exists: this.collections.has(name) }),
    getCollections: async () => ({
      collections: Array.from(this.collections.keys()).map((name) => ({ name }))
    }),
    getCollection: async (name: string) => {
      const col = this.collections.get(name);
      if (!col) throw new Error(`Collection ${name} not found`);
      return {
        config: {
          params: {
            vectors: { size: col.size, distance: 'Cosine' }
          }
        }
      } as never;
    },
    createCollection: async (name: string, args: { vectors?: unknown }) => {
      const vecCfg = args.vectors as { size: number };
      this.collections.set(name, { size: vecCfg.size, points: new Map() });
      this.payloadIndexes.set(name, new Set());
      return true;
    },
    createPayloadIndex: async (name: string, args: { field_name: string }) => {
      if (!this.payloadIndexes.has(name)) {
        this.payloadIndexes.set(name, new Set());
      }
      this.payloadIndexes.get(name)!.add(args.field_name);
      return { operation_id: 1, status: 'completed' } as never;
    },
    upsert: async (name: string, args: { points?: Array<{ id: string | number; vector: unknown; payload?: Record<string, unknown> | null }> }) => {
      const col = this.collections.get(name);
      if (!col) throw new Error(`Collection ${name} not found`);
      for (const pt of args.points ?? []) {
        col.points.set(String(pt.id), {
          id: String(pt.id),
          vector: pt.vector as number[],
          payload: { ...(pt.payload ?? {}) }
        });
      }
      return { operation_id: 1, status: 'completed' } as never;
    },
    setPayload: async (name: string, args: { payload: Record<string, unknown>; filter?: { must?: Array<Record<string, unknown>> } }) => {
      const col = this.collections.get(name);
      if (!col) throw new Error(`Collection ${name} not found`);
      for (const pt of col.points.values()) {
        if (matchesFilter(pt.payload, args.filter)) {
          pt.payload = { ...pt.payload, ...args.payload };
        }
      }
      return { operation_id: 1, status: 'completed' } as never;
    },
    delete: async (name: string, args: { filter?: { must?: Array<Record<string, unknown>> } }) => {
      const col = this.collections.get(name);
      if (!col) return { operation_id: 1, status: 'completed' } as never;
      for (const [id, pt] of col.points.entries()) {
        if (matchesFilter(pt.payload, args.filter)) {
          col.points.delete(id);
        }
      }
      return { operation_id: 1, status: 'completed' } as never;
    },
    count: async (name: string, args?: { filter?: { must?: Array<Record<string, unknown>> } }) => {
      const col = this.collections.get(name);
      if (!col) return { count: 0 };
      let count = 0;
      for (const pt of col.points.values()) {
        if (matchesFilter(pt.payload, args?.filter)) count++;
      }
      return { count };
    },
    query: async (name: string, args: { query?: unknown; filter?: { must?: Array<Record<string, unknown>> }; limit?: number; score_threshold?: number }) => {
      const col = this.collections.get(name);
      if (!col) throw new Error(`Collection ${name} not found`);
      const qVec = args.query as number[];
      const scored = [];
      for (const pt of col.points.values()) {
        if (!matchesFilter(pt.payload, args.filter)) continue;
        const score = cosineSimilarity(qVec, pt.vector);
        if (args.score_threshold !== undefined && score < args.score_threshold) continue;
        scored.push({
          id: pt.id,
          version: 1,
          score,
          payload: pt.payload
        });
      }
      scored.sort((a, b) => b.score - a.score);
      return { points: scored.slice(0, args.limit ?? 10) } as never;
    }
  };

  resetPoints(): void {
    for (const col of this.collections.values()) {
      col.points.clear();
    }
  }

  getAllPoints(collectionName = 'virallens_chunks'): StoredPoint[] {
    return Array.from(this.collections.get(collectionName)?.points.values() ?? []);
  }
}
