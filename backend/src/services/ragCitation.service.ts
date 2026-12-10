import type { IVerifiedCitation } from '../models/ChatMessage.js';
import { ApiError } from '../utils/ApiError.js';
import { toVerifiedCitation, type RetrievedEvidence } from './ragRetrieval.service.js';

export interface RawLlmRagResponse {
  answered: boolean;
  answer: string;
  citedIds: string[];
}

export interface VerifiedRagOutput {
  answer: string;
  citations: IVerifiedCitation[];
  grounded: boolean;
  rejectedCitationIds: string[];
}

const UNVERIFIED_FALLBACK_ANSWER =
  'I could not verify supporting citations in your uploaded documents for that answer, so I cannot provide an unverified response.';

const INSUFFICIENT_INFO_FALLBACK =
  'Your uploaded documents do not contain enough information to answer that question.';

export function parseLlmRagJson(rawContent: string): RawLlmRagResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    throw new ApiError(502, 'LLM returned malformed JSON response', 'RAG_INVALID_LLM_RESPONSE');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ApiError(502, 'LLM response must be a JSON object', 'RAG_INVALID_LLM_RESPONSE');
  }

  const obj = parsed as Record<string, unknown>;
  const answered = typeof obj.answered === 'boolean' ? obj.answered : false;
  const answer = typeof obj.answer === 'string' ? obj.answer.trim() : '';
  const citedIds = Array.isArray(obj.citedIds)
    ? obj.citedIds.filter((id): id is string => typeof id === 'string').map((id) => id.trim())
    : [];

  return { answered, answer, citedIds };
}

function stripInvalidInlineMarkers(answer: string, validIds: Set<string>): string {
  return answer
    .replace(/\[([A-Za-z0-9_-]+)\]/g, (full, id: string) => {
      if (validIds.has(id)) return full;
      // Only strip citation-like markers (e.g. [C99], [doc1], etc.)
      if (/^C\d+$/i.test(id)) return '';
      return full;
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;!?])/g, '$1')
    .trim();
}

export function verifyAndAttachCitations(
  llmResponse: RawLlmRagResponse,
  evidence: RetrievedEvidence[]
): VerifiedRagOutput {
  const evidenceById = new Map<string, RetrievedEvidence>(
    evidence.map((item) => [item.citationId, item])
  );

  // If the LLM explicitly abstained, return ungrounded with zero citations
  if (!llmResponse.answered) {
    return {
      answer: llmResponse.answer || INSUFFICIENT_INFO_FALLBACK,
      citations: [],
      grounded: false,
      rejectedCitationIds: []
    };
  }

  const verifiedCitations: IVerifiedCitation[] = [];
  const seenValidIds = new Set<string>();
  const rejectedCitationIds: string[] = [];

  for (const rawId of llmResponse.citedIds) {
    const matched = evidenceById.get(rawId);
    if (!matched) {
      rejectedCitationIds.push(rawId);
      continue;
    }
    if (!seenValidIds.has(rawId)) {
      seenValidIds.add(rawId);
      verifiedCitations.push(toVerifiedCitation(matched));
    }
  }

  // Also detect any inline [C99] markers that the LLM wrote in prose
  const inlineMatches = llmResponse.answer.matchAll(/\[(C\d+)\]/gi);
  for (const match of inlineMatches) {
    const markerId = match[1];
    if (!evidenceById.has(markerId) && !rejectedCitationIds.includes(markerId)) {
      rejectedCitationIds.push(markerId);
    }
  }

  // Fail closed: never allow an affirmative factual answer without at least one verified citation
  if (verifiedCitations.length === 0) {
    return {
      answer: UNVERIFIED_FALLBACK_ANSWER,
      citations: [],
      grounded: false,
      rejectedCitationIds
    };
  }

  const cleanedAnswer = stripInvalidInlineMarkers(llmResponse.answer, seenValidIds);

  return {
    answer: cleanedAnswer || UNVERIFIED_FALLBACK_ANSWER,
    citations: verifiedCitations,
    grounded: true,
    rejectedCitationIds
  };
}
