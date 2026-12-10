import { DocumentModel } from '../models/Document.js';
import { DocumentVersion } from '../models/DocumentVersion.js';
import { logger } from '../utils/logger.js';
import { chunkDocumentPages, type DocumentChunk } from './chunking.service.js';
import { extractPdfPages } from './pdf.service.js';
import { readPrivatePdf } from './storage.service.js';

export interface IngestionOutput {
  chunks: DocumentChunk[];
}

const activeJobs = new Map<string, Promise<void>>();

export async function processDocumentVersion(
  documentId: string,
  versionNumber: number
): Promise<IngestionOutput | null> {
  const doc = await DocumentModel.findById(documentId);
  if (!doc || doc.status === 'deleting') {
    return null;
  }

  const version = await DocumentVersion.findOne({ documentId, versionNumber });
  if (!version) {
    return null;
  }

  try {
    version.status = 'processing';
    await version.save();

    if (doc.activeVersion === null) {
      doc.status = 'processing';
      await doc.save();
    }

    const buffer = await readPrivatePdf(version.storageRef);
    const extraction = await extractPdfPages(buffer);

    const chunks = chunkDocumentPages({
      userId: doc.userId.toString(),
      documentId: doc._id.toString(),
      documentVersion: version.versionNumber,
      pages: extraction.pages
    });

    // Re-check that the document was not deleted while extraction ran
    const latestDoc = await DocumentModel.findById(documentId);
    if (!latestDoc || latestDoc.status === 'deleting') {
      return null;
    }

    version.status = 'ready';
    version.extractionMetadata = {
      ...extraction.metadata,
      chunkCount: chunks.length
    };
    version.errorMessage = null;
    await version.save();

    latestDoc.activeVersion = version.versionNumber;
    latestDoc.storedFileRef = version.storageRef;
    latestDoc.mimeType = version.mimeType;
    latestDoc.fileSize = version.fileSize;
    latestDoc.status = 'ready';
    latestDoc.lastError = null;
    await latestDoc.save();

    logger.info('Document version ingested', {
      documentId,
      versionNumber,
      pageCount: extraction.metadata.pageCount,
      chunkCount: chunks.length
    });

    return { chunks };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'PDF ingestion failed';
    logger.error('Document ingestion failed', { documentId, versionNumber, error: message });

    await DocumentVersion.updateOne(
      { documentId, versionNumber },
      { $set: { status: 'failed', errorMessage: message } }
    );

    const latestDoc = await DocumentModel.findById(documentId);
    if (latestDoc && latestDoc.status !== 'deleting') {
      if (latestDoc.activeVersion === null) {
        latestDoc.status = 'failed';
      }
      latestDoc.lastError = message;
      await latestDoc.save();
    }

    return null;
  }
}

export function enqueueDocumentIngestion(documentId: string, versionNumber: number): void {
  const key = `${documentId}:${versionNumber}`;
  const job = new Promise<void>((resolve) => {
    setImmediate(async () => {
      try {
        await processDocumentVersion(documentId, versionNumber);
      } finally {
        activeJobs.delete(key);
        resolve();
      }
    });
  });

  activeJobs.set(key, job);
}

export async function waitForAllIngestions(): Promise<void> {
  await Promise.all(Array.from(activeJobs.values()));
}
