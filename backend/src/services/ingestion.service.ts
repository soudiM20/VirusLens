import { ensureQdrantCollection, getQdrantClient, type QdrantClientLike } from '../config/qdrant.js';
import { DocumentModel } from '../models/Document.js';
import { DocumentVersion } from '../models/DocumentVersion.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { chunkDocumentPages, type DocumentChunk } from './chunking.service.js';
import {
  generateEmbeddings,
  getOpenAIClient,
  type EmbeddingClientLike
} from './embedding.service.js';
import type { OcrSessionFactory } from './ocr.service.js';
import { extractPdfPages } from './pdf.service.js';
import { readPrivatePdf } from './storage.service.js';
import {
  deleteVersionVectors,
  setVersionActiveState,
  upsertDocumentVectors
} from './vector.service.js';

export interface IngestionDeps {
  embeddingClient?: EmbeddingClientLike;
  qdrantClient?: QdrantClientLike;
  ocrSessionFactory?: OcrSessionFactory;
}

export interface IngestionOutput {
  chunks: DocumentChunk[];
  pointIds: string[];
}

const activeJobs = new Map<string, Promise<void>>();

export async function processDocumentVersion(
  documentId: string,
  versionNumber: number,
  deps: IngestionDeps = {}
): Promise<IngestionOutput | null> {
  const doc = await DocumentModel.findById(documentId);
  if (!doc || doc.status === 'deleting') {
    return null;
  }

  const version = await DocumentVersion.findOne({ documentId, versionNumber });
  if (!version) {
    return null;
  }

  const userId = doc.userId.toString();
  const qdrantClient = deps.qdrantClient ?? getQdrantClient();
  const embeddingClient = deps.embeddingClient ?? getOpenAIClient();
  const previousActiveVersion = doc.activeVersion;

  try {
    version.status = 'processing';
    version.errorMessage = null;
    await version.save();

    if (doc.activeVersion === null) {
      doc.status = 'processing';
    }
    doc.processingStage = 'extracting';
    await doc.save();

    const buffer = await readPrivatePdf(version.storageRef);
    const extraction = await extractPdfPages(buffer, {
      ocrSessionFactory: deps.ocrSessionFactory
    });

    await DocumentModel.updateOne(
      { _id: documentId, status: { $ne: 'deleting' } },
      { $set: { processingStage: 'chunking' } }
    );

    const chunks = chunkDocumentPages({
      userId,
      documentId,
      documentVersion: version.versionNumber,
      pages: extraction.pages
    });

    if (chunks.length === 0) {
      throw new ApiError(
        422,
        'No searchable text could be extracted from this PDF document',
        'EMPTY_PDF_CONTENT'
      );
    }

    await DocumentModel.updateOne(
      { _id: documentId, status: { $ne: 'deleting' } },
      { $set: { processingStage: 'embedding' } }
    );

    await ensureQdrantCollection(qdrantClient);

    const embeddings = await generateEmbeddings(
      chunks.map((chunk) => chunk.text),
      { client: embeddingClient }
    );

    await DocumentModel.updateOne(
      { _id: documentId, status: { $ne: 'deleting' } },
      { $set: { processingStage: 'indexing' } }
    );

    // Upsert new version vectors inactive first so cutover is atomic
    const pointIds = await upsertDocumentVectors({
      chunks,
      documentName: version.originalFilename,
      embeddings,
      isActiveVersion: false,
      client: qdrantClient
    });

    // Re-check that the document was not deleted while processing ran
    const latestDoc = await DocumentModel.findById(documentId);
    if (!latestDoc || latestDoc.status === 'deleting') {
      await deleteVersionVectors({
        userId,
        documentId,
        documentVersion: version.versionNumber,
        client: qdrantClient
      }).catch(() => undefined);
      return null;
    }

    // Activate new version vectors in Qdrant
    await setVersionActiveState({
      userId,
      documentId,
      documentVersion: version.versionNumber,
      isActiveVersion: true,
      client: qdrantClient
    });

    // Clean up obsolete previous active version vectors after new version is live
    if (previousActiveVersion !== null && previousActiveVersion !== version.versionNumber) {
      await deleteVersionVectors({
        userId,
        documentId,
        documentVersion: previousActiveVersion,
        client: qdrantClient
      });

      await DocumentVersion.updateOne(
        { documentId, versionNumber: previousActiveVersion },
        { $set: { status: 'superseded' } }
      );
    }

    version.status = 'ready';
    version.extractionMetadata = {
      ...extraction.metadata,
      chunkCount: chunks.length
    };
    version.errorMessage = null;
    await version.save();

    latestDoc.activeVersion = version.versionNumber;
    latestDoc.originalFilename = version.originalFilename;
    latestDoc.storedFileRef = version.storageRef;
    latestDoc.mimeType = version.mimeType;
    latestDoc.fileSize = version.fileSize;
    latestDoc.status = 'ready';
    latestDoc.processingStage = null;
    latestDoc.lastError = null;
    await latestDoc.save();

    logger.info('Document version ingested and activated', {
      documentId,
      versionNumber,
      pageCount: extraction.metadata.pageCount,
      ocrPagesUsed: extraction.metadata.ocrPagesUsed,
      chunkCount: chunks.length
    });

    return { chunks, pointIds };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'PDF ingestion failed';
    logger.error('Document ingestion failed', { documentId, versionNumber, error: message });

    // Remove any partially written vectors for the failed version
    await deleteVersionVectors({
      userId,
      documentId,
      documentVersion: versionNumber,
      client: qdrantClient
    }).catch(() => undefined);

    await DocumentVersion.updateOne(
      { documentId, versionNumber },
      { $set: { status: 'failed', errorMessage: message } }
    );

    const latestDoc = await DocumentModel.findById(documentId);
    if (latestDoc && latestDoc.status !== 'deleting') {
      // Preserve previous valid activeVersion when a replacement fails
      if (latestDoc.activeVersion === null) {
        latestDoc.status = 'failed';
      } else {
        latestDoc.status = 'ready';
      }
      latestDoc.processingStage = null;
      latestDoc.lastError = message;
      await latestDoc.save();
    }

    return null;
  }
}

export function enqueueDocumentIngestion(
  documentId: string,
  versionNumber: number,
  deps: IngestionDeps = {}
): void {
  const key = `${documentId}:${versionNumber}`;
  if (activeJobs.has(key)) {
    return;
  }

  const job = new Promise<void>((resolve) => {
    setImmediate(async () => {
      try {
        await processDocumentVersion(documentId, versionNumber, deps);
      } finally {
        activeJobs.delete(key);
        resolve();
      }
    });
  });

  activeJobs.set(key, job);
}

export async function waitForAllIngestions(): Promise<void> {
  while (activeJobs.size > 0) {
    await Promise.all(Array.from(activeJobs.values()));
  }
}

/**
 * Recovers DocumentVersions left in 'pending' or 'processing' after an unexpected
 * server shutdown/restart and safely re-enqueues them.
 */
export async function recoverInterruptedIngestions(
  deps: IngestionDeps = {},
  options: { staleOnlyMs?: number } = {}
): Promise<number> {
  const cutoff =
    options.staleOnlyMs !== undefined ? new Date(Date.now() - options.staleOnlyMs) : null;

  const query: Record<string, unknown> = {
    status: { $in: ['pending', 'processing'] }
  };
  if (cutoff) {
    query.updatedAt = { $lte: cutoff };
  }

  const stuckVersions = await DocumentVersion.find(query).sort({ createdAt: 1 });
  let recoveredCount = 0;

  for (const version of stuckVersions) {
    const docId = version.documentId.toString();
    const key = `${docId}:${version.versionNumber}`;
    if (activeJobs.has(key)) {
      continue;
    }

    const parentDoc = await DocumentModel.findById(docId).lean();
    if (!parentDoc || parentDoc.status === 'deleting') {
      continue;
    }

    const qdrantClient = deps.qdrantClient ?? getQdrantClient();
    await deleteVersionVectors({
      userId: version.userId.toString(),
      documentId: docId,
      documentVersion: version.versionNumber,
      client: qdrantClient
    }).catch(() => undefined);

    enqueueDocumentIngestion(docId, version.versionNumber, deps);
    recoveredCount++;
  }

  if (recoveredCount > 0) {
    logger.info('Recovered interrupted document ingestion jobs', { recoveredCount });
  }

  return recoveredCount;
}
