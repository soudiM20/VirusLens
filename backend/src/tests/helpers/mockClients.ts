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
