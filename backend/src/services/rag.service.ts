import OpenAI from 'openai';
import { env } from '../config/env.js';
import type { IVerifiedCitation } from '../models/ChatMessage.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import type { EmbeddingClientLike } from './embedding.service.js';
import { parseLlmRagJson, verifyAndAttachCitations } from './ragCitation.service.js';
import { buildRagPrompt } from './ragPrompt.service.js';
import { retrieveRelevantEvidence } from './ragRetrieval.service.js';
import type { VectorSearchRunner } from './vector.service.js';

export interface ChatCompletionClientLike {
  chat: {
    completions: {
      create(params: {
        model: string;
        temperature?: number;
        max_tokens?: number;
        response_format?: { type: 'json_object' };
        messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      }): Promise<{
        choices: Array<{ message?: { content?: string | null } }>;
      }>;
    };
  };
}

let cachedChatClient: ChatCompletionClientLike | null = null;

export function getOpenAIChatClient(): ChatCompletionClientLike {
  if (!cachedChatClient) {
    const apiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new ApiError(
        503,
        'OpenAI API key is not configured on the server',
        'OPENAI_NOT_CONFIGURED'
      );
    }
    cachedChatClient = new OpenAI({
      apiKey,
      maxRetries: 1
    });
  }
  return cachedChatClient;
}

export function setChatClientForTesting(client: ChatCompletionClientLike | null): void {
  cachedChatClient = client;
}

export interface AskRagInput {
  userId: string;
  question: string;
  explicitDocumentIds?: string[];
  fallbackDocumentIds?: string[];
  embeddingClient?: EmbeddingClientLike;
  vectorSearchRunner?: VectorSearchRunner;
  chatClient?: ChatCompletionClientLike;
}

export interface AskRagResult {
  answer: string;
  citations: IVerifiedCitation[];
  grounded: boolean;
  readyDocumentIds: string[];
  retrievedCount: number;
  model: string;
}

export async function answerQuestionWithRag(input: AskRagInput): Promise<AskRagResult> {
  const model = env.OPENAI_CHAT_MODEL;

  const retrieval = await retrieveRelevantEvidence({
    userId: input.userId,
    question: input.question,
    explicitDocumentIds: input.explicitDocumentIds,
    fallbackDocumentIds: input.fallbackDocumentIds,
    embeddingClient: input.embeddingClient,
    vectorSearchRunner: input.vectorSearchRunner
  });

  if (retrieval.readyDocumentIds.length === 0) {
    return {
      answer:
        'You do not have any ready documents available to search. Please upload a PDF and wait for processing to finish.',
      citations: [],
      grounded: false,
      readyDocumentIds: [],
      retrievedCount: 0,
      model
    };
  }

  if (retrieval.evidence.length === 0) {
    return {
      answer:
        'I could not find relevant information in your uploaded documents to answer that question.',
      citations: [],
      grounded: false,
      readyDocumentIds: retrieval.readyDocumentIds,
      retrievedCount: 0,
      model
    };
  }

  const { systemPrompt, userPrompt } = buildRagPrompt(input.question, retrieval.evidence);
  const chatClient = input.chatClient ?? getOpenAIChatClient();

  let rawContent: string | null | undefined;
  try {
    const completion = await chatClient.chat.completions.create({
      model,
      temperature: 0.1,
      max_tokens: env.RAG_MAX_OUTPUT_TOKENS,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    });
    rawContent = completion.choices[0]?.message?.content;
  } catch (error) {
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? Number((error as { status: unknown }).status)
        : undefined;
    const message = error instanceof Error ? error.message : 'OpenAI chat completion failed';
    throw new ApiError(
      status && status >= 400 && status < 500 ? status : 502,
      `Answer generation failed: ${message}`,
      status === 429 ? 'LLM_RATE_LIMITED' : 'LLM_FAILED'
    );
  }

  if (!rawContent) {
    throw new ApiError(502, 'LLM returned an empty response', 'RAG_EMPTY_LLM_RESPONSE');
  }

  const parsed = parseLlmRagJson(rawContent);
  const verified = verifyAndAttachCitations(parsed, retrieval.evidence);

  logger.info('RAG question answered', {
    userId: input.userId,
    retrievedCount: retrieval.evidence.length,
    verifiedCitations: verified.citations.length,
    rejectedCitations: verified.rejectedCitationIds.length,
    grounded: verified.grounded
  });

  return {
    answer: verified.answer,
    citations: verified.citations,
    grounded: verified.grounded,
    readyDocumentIds: retrieval.readyDocumentIds,
    retrievedCount: retrieval.evidence.length,
    model
  };
}
