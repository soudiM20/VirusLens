import { env } from '../config/env.js';
import type { QdrantClientLike } from '../config/qdrant.js';
import { DocumentModel } from '../models/Document.js';
import type { IVerifiedCitation } from '../models/ChatMessage.js';
import { ApiError } from '../utils/ApiError.js';
import { generateEmbeddings, type EmbeddingClientLike } from './embedding.service.js';
import { searchActiveUserVectors } from './vector.service.js';

export interface RetrievedEvidence {
  citationId: string;
  pointId: string;
  documentId: string;
  documentName: string;
  documentVersion: number;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  hasTable: boolean;
  score: number;
}

export interface RetrieveEvidenceInput {
  userId: string;
  question: string;
  explicitDocumentIds?: string[];
  fallbackDocumentIds?: string[];
  topK?: number;
  minScore?: number;
  maxContextChars?: number;
  embeddingClient?: EmbeddingClientLike;
  qdrantClient?: QdrantClientLike;
}

export interface RetrieveEvidenceResult {
  readyDocumentIds: string[];
  evidence: RetrievedEvidence[];
  hadScopedDocuments: boolean;
}

export function toVerifiedCitation(item: RetrievedEvidence): IVerifiedCitation {
  return {
    citationId: item.citationId,
    documentId: item.documentId,
    documentName: item.documentName,
    documentVersion: item.documentVersion,
    pageNumber: item.pageNumber,
    chunkIndex: item.chunkIndex,
    pointId: item.pointId,
    excerpt: item.text,
    score: Number(item.score.toFixed(4))
  };
}

export async function validateOwnedReadyDocuments(
  userId: string,
  documentIds: string[]
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(documentIds));
  if (uniqueIds.length === 0) {
    return [];
  }

  const docs = await DocumentModel.find({
    _id: { $in: uniqueIds },
    userId,
    status: { $ne: 'deleting' }
  })
    .select('_id status activeVersion')
    .lean();

  if (docs.length !== uniqueIds.length) {
    throw new ApiError(404, 'One or more selected documents were not found', 'DOCUMENT_NOT_FOUND');
  }

  const notReady = docs.filter((doc) => doc.status !== 'ready' || doc.activeVersion === null);
  if (notReady.length > 0) {
    throw new ApiError(
      409,
      'One or more selected documents are still processing or failed and cannot be queried yet',
      'DOCUMENT_NOT_READY'
    );
  }

  return uniqueIds;
}

export async function retrieveRelevantEvidence(
  input: RetrieveEvidenceInput
): Promise<RetrieveEvidenceResult> {
  const {
    userId,
    question,
    explicitDocumentIds,
    fallbackDocumentIds,
    topK = env.RAG_TOP_K,
    minScore = env.RAG_MIN_SCORE,
    maxContextChars = env.RAG_MAX_CONTEXT_CHARS,
    embeddingClient,
    qdrantClient
  } = input;

  let targetDocFilterIds: string[] | undefined;

  if (explicitDocumentIds && explicitDocumentIds.length > 0) {
    targetDocFilterIds = await validateOwnedReadyDocuments(userId, explicitDocumentIds);
  } else if (fallbackDocumentIds && fallbackDocumentIds.length > 0) {
    targetDocFilterIds = Array.from(new Set(fallbackDocumentIds));
  }

  const mongoFilter: Record<string, unknown> = {
    userId,
    status: 'ready',
    activeVersion: { $ne: null }
  };
  if (targetDocFilterIds) {
    mongoFilter._id = { $in: targetDocFilterIds };
  }

  const readyDocs = await DocumentModel.find(mongoFilter)
    .select('_id originalFilename activeVersion')
    .lean();

  if (readyDocs.length === 0) {
    return {
      readyDocumentIds: [],
      evidence: [],
      hadScopedDocuments: Boolean(targetDocFilterIds && targetDocFilterIds.length > 0)
    };
  }

  const readyDocsById = new Map(
    readyDocs.map((doc) => [
      doc._id.toString(),
      {
        originalFilename: doc.originalFilename,
        activeVersion: doc.activeVersion as number
      }
    ])
  );
  const readyDocumentIds = Array.from(readyDocsById.keys());

  const [queryVector] = await generateEmbeddings([question], {
    client: embeddingClient
  });

  const hits = await searchActiveUserVectors({
    userId,
    queryVector,
    documentIds: readyDocumentIds,
    limit: topK,
    scoreThreshold: minScore,
    client: qdrantClient
  });

  // Defense-in-depth verification against live MongoDB ownership and activeVersion
  const verifiedEvidence: RetrievedEvidence[] = [];
  let usedChars = 0;

  for (const hit of hits) {
    const p = hit.payload;
    if (p.userId !== userId || p.isActiveVersion !== true) {
      continue;
    }

    const liveDoc = readyDocsById.get(p.documentId);
    if (!liveDoc || p.documentVersion !== liveDoc.activeVersion) {
      continue;
    }

    const text = typeof p.text === 'string' ? p.text.trim() : '';
    if (!text) {
      continue;
    }

    if (verifiedEvidence.length > 0 && usedChars + text.length > maxContextChars) {
      break;
    }

    usedChars += text.length;
    verifiedEvidence.push({
      citationId: `C${verifiedEvidence.length + 1}`,
      pointId: hit.pointId,
      documentId: p.documentId,
      documentName: liveDoc.originalFilename,
      documentVersion: liveDoc.activeVersion,
      pageNumber: p.pageNumber,
      chunkIndex: p.chunkIndex,
      text,
      hasTable: Boolean(p.hasTable),
      score: hit.score
    });
  }

  return {
    readyDocumentIds,
    evidence: verifiedEvidence,
    hadScopedDocuments: true
  };
}
