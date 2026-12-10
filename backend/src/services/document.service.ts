import mongoose from 'mongoose';
import { DocumentModel, type IDocument } from '../models/Document.js';
import { DocumentVersion, type IDocumentVersion } from '../models/DocumentVersion.js';
import { ApiError } from '../utils/ApiError.js';
import { validateUploadedPdf } from '../utils/pdfValidation.js';
import { enqueueDocumentIngestion } from './ingestion.service.js';
import { deletePrivatePdf, savePrivatePdf } from './storage.service.js';

export interface DocumentDto {
  id: string;
  userId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  activeVersion: number | null;
  latestVersion: number;
  status: IDocument['status'];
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
  file: Express.Multer.File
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

    enqueueDocumentIngestion(doc._id.toString(), 1);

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

export async function deleteUserDocument(
  userId: string,
  documentId: string
): Promise<{ deletedDocumentId: string; deletedVersionsCount: number }> {
  const doc = await DocumentModel.findOneAndUpdate(
    { _id: documentId, userId, status: { $ne: 'deleting' } },
    { $set: { status: 'deleting' } },
    { new: true }
  );

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const versions = await DocumentVersion.find({ documentId, userId });
  const storageRefs = new Set<string>([doc.storedFileRef]);
  for (const v of versions) {
    storageRefs.add(v.storageRef);
  }

  for (const ref of storageRefs) {
    await deletePrivatePdf(ref);
  }

  const versionDeleteResult = await DocumentVersion.deleteMany({ documentId, userId });
  await DocumentModel.deleteOne({ _id: documentId, userId });

  return {
    deletedDocumentId: documentId,
    deletedVersionsCount: versionDeleteResult.deletedCount ?? 0
  };
}
