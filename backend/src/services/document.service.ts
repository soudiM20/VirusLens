import mongoose from 'mongoose';
import { DocumentModel, type IDocument, type ProcessingStage } from '../models/Document.js';
import { DocumentVersion, type IDocumentVersion } from '../models/DocumentVersion.js';
import { ApiError } from '../utils/ApiError.js';
import { validateUploadedPdf } from '../utils/pdfValidation.js';
import {
  coordinateDocumentDeletion,
  type DeletionDeps,
  type DeletionResult
} from './deletion.service.js';
import { enqueueDocumentIngestion, type IngestionDeps } from './ingestion.service.js';
import { deletePrivatePdf, readPrivatePdf, savePrivatePdf } from './storage.service.js';
import { deleteVersionVectors } from './vector.service.js';

export interface DocumentDto {
  id: string;
  userId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  activeVersion: number | null;
  latestVersion: number;
  status: IDocument['status'];
  processingStage: ProcessingStage;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentVersionDto {
  id: string;
  documentId: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  status: IDocumentVersion['status'];
  extractionMetadata: IDocumentVersion['extractionMetadata'];
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toDocumentDto(doc: IDocument): DocumentDto {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    originalFilename: doc.originalFilename,
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    activeVersion: doc.activeVersion,
    latestVersion: doc.latestVersion,
    status: doc.status,
    processingStage: doc.processingStage ?? null,
    lastError: doc.lastError,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

function toVersionDto(version: IDocumentVersion): DocumentVersionDto {
  return {
    id: version._id.toString(),
    documentId: version.documentId.toString(),
    versionNumber: version.versionNumber,
    originalFilename: version.originalFilename,
    mimeType: version.mimeType,
    fileSize: version.fileSize,
    sha256: version.sha256,
    status: version.status,
    extractionMetadata: version.extractionMetadata,
    errorMessage: version.errorMessage,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt
  };
}

export async function uploadNewDocument(
  userId: string,
  file: Express.Multer.File,
  deps: IngestionDeps = {}
): Promise<{ document: DocumentDto; version: DocumentVersionDto }> {
  const safeFilename = validateUploadedPdf(file);
  const stored = await savePrivatePdf(userId, file.buffer);

  const documentId = new mongoose.Types.ObjectId();

  try {
    const doc = await DocumentModel.create({
      _id: documentId,
      userId,
      originalFilename: safeFilename,
      storedFileRef: stored.storageRef,
      mimeType: 'application/pdf',
      fileSize: stored.fileSize,
      activeVersion: null,
      latestVersion: 1,
      status: 'pending',
      processingStage: 'queued',
      lastError: null
    });

    const version = await DocumentVersion.create({
      documentId: doc._id,
      userId,
      versionNumber: 1,
      originalFilename: safeFilename,
      storageRef: stored.storageRef,
      mimeType: 'application/pdf',
      fileSize: stored.fileSize,
      sha256: stored.sha256,
      status: 'pending',
      extractionMetadata: null,
      errorMessage: null
    });

    enqueueDocumentIngestion(doc._id.toString(), 1, deps);

    return {
      document: toDocumentDto(doc),
      version: toVersionDto(version)
    };
  } catch (error) {
    await deletePrivatePdf(stored.storageRef).catch(() => undefined);
    await DocumentVersion.deleteMany({ documentId }).catch(() => undefined);
    await DocumentModel.deleteOne({ _id: documentId }).catch(() => undefined);
    throw error;
  }
}

export async function replaceUserDocument(
  userId: string,
  documentId: string,
  file: Express.Multer.File,
  deps: IngestionDeps = {}
): Promise<{ document: DocumentDto; version: DocumentVersionDto }> {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    userId,
    status: { $ne: 'deleting' }
  });

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const inFlightVersion = await DocumentVersion.findOne({
    documentId: doc._id,
    status: { $in: ['pending', 'processing'] }
  }).lean();

  if (inFlightVersion) {
    throw new ApiError(
      409,
      'A version of this document is currently processing. Please wait before replacing.',
      'VERSION_PROCESSING_IN_PROGRESS'
    );
  }

  const safeFilename = validateUploadedPdf(file);
  const stored = await savePrivatePdf(userId, file.buffer);
  const nextVersionNumber = doc.latestVersion + 1;

  try {
    const version = await DocumentVersion.create({
      documentId: doc._id,
      userId,
      versionNumber: nextVersionNumber,
      originalFilename: safeFilename,
      storageRef: stored.storageRef,
      mimeType: 'application/pdf',
      fileSize: stored.fileSize,
      sha256: stored.sha256,
      status: 'pending',
      extractionMetadata: null,
      errorMessage: null
    });

    doc.latestVersion = nextVersionNumber;
    if (doc.activeVersion === null) {
      doc.status = 'pending';
    }
    doc.processingStage = 'queued';
    doc.lastError = null;
    await doc.save();

    enqueueDocumentIngestion(doc._id.toString(), nextVersionNumber, deps);

    return {
      document: toDocumentDto(doc),
      version: toVersionDto(version)
    };
  } catch (error) {
    await deletePrivatePdf(stored.storageRef).catch(() => undefined);
    await DocumentVersion.deleteOne({
      documentId: doc._id,
      versionNumber: nextVersionNumber
    }).catch(() => undefined);
    throw error;
  }
}

export async function retryUserDocumentIngestion(
  userId: string,
  documentId: string,
  deps: IngestionDeps = {}
): Promise<{ document: DocumentDto; version: DocumentVersionDto }> {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    userId,
    status: { $ne: 'deleting' }
  });

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const latestVersion = await DocumentVersion.findOne({
    documentId: doc._id,
    versionNumber: doc.latestVersion
  });

  if (!latestVersion) {
    throw new ApiError(404, 'Document version not found', 'VERSION_NOT_FOUND');
  }

  if (latestVersion.status !== 'failed') {
    throw new ApiError(
      409,
      `Latest version (v${latestVersion.versionNumber}) has status "${latestVersion.status}" and cannot be retried`,
      'VERSION_NOT_RETRYABLE'
    );
  }

  await deleteVersionVectors({
    userId,
    documentId,
    documentVersion: latestVersion.versionNumber,
    client: deps.qdrantClient
  }).catch(() => undefined);

  latestVersion.status = 'pending';
  latestVersion.errorMessage = null;
  await latestVersion.save();

  if (doc.activeVersion === null) {
    doc.status = 'pending';
  }
  doc.processingStage = 'queued';
  doc.lastError = null;
  await doc.save();

  enqueueDocumentIngestion(doc._id.toString(), latestVersion.versionNumber, deps);

  return {
    document: toDocumentDto(doc),
    version: toVersionDto(latestVersion)
  };
}

export async function listUserDocuments(userId: string): Promise<DocumentDto[]> {
  const docs = await DocumentModel.find({
    userId,
    status: { $ne: 'deleting' }
  }).sort({ updatedAt: -1 });

  return docs.map(toDocumentDto);
}

export async function getUserDocumentById(
  userId: string,
  documentId: string
): Promise<DocumentDto> {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    userId,
    status: { $ne: 'deleting' }
  });

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  return toDocumentDto(doc);
}

export async function getUserDocumentVersions(
  userId: string,
  documentId: string
): Promise<DocumentVersionDto[]> {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    userId,
    status: { $ne: 'deleting' }
  }).lean();

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const versions = await DocumentVersion.find({
    documentId,
    userId
  }).sort({ versionNumber: -1 });

  return versions.map(toVersionDto);
}

export async function getUserDocumentFile(
  userId: string,
  documentId: string,
  requestedVersion?: number
): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const doc = await DocumentModel.findOne({
    _id: documentId,
    userId,
    status: { $ne: 'deleting' }
  }).lean();

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const targetVersion = requestedVersion ?? doc.activeVersion ?? doc.latestVersion;
  const version = await DocumentVersion.findOne({
    documentId: doc._id,
    userId,
    versionNumber: targetVersion
  }).lean();

  if (!version) {
    throw new ApiError(404, 'Requested document version not found', 'VERSION_NOT_FOUND');
  }

  const buffer = await readPrivatePdf(version.storageRef);
  return {
    buffer,
    filename: version.originalFilename,
    mimeType: version.mimeType
  };
}

export async function deleteUserDocument(
  userId: string,
  documentId: string,
  deps: DeletionDeps = {}
): Promise<DeletionResult> {
  return coordinateDocumentDeletion(userId, documentId, deps);
}
