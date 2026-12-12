import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';

export const PDF_GRIDFS_BUCKET = 'pdf_uploads';

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;
const STORAGE_REF_PATTERN = /^([a-zA-Z0-9_-]+)\/([a-f0-9]{24})\.pdf$/;

function getGridFsBucket(): mongoose.mongo.GridFSBucket {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== 1) {
    throw new ApiError(500, 'Database connection is not ready for file storage', 'STORAGE_NOT_READY');
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: PDF_GRIDFS_BUCKET });
}

function parseStorageRef(storageRef: string): {
  userId: string;
  objectId: mongoose.Types.ObjectId;
} {
  const normalized = storageRef.replace(/\\/g, '/');
  const match = STORAGE_REF_PATTERN.exec(normalized);
  if (!match) {
    throw new ApiError(400, 'Invalid storage reference', 'INVALID_STORAGE_REF');
  }
  const [, userId, hexId] = match;
  return {
    userId,
    objectId: new mongoose.Types.ObjectId(hexId)
  };
}

export interface StoredFileResult {
  storageRef: string;
  sha256: string;
  fileSize: number;
}

/**
 * Stores a private user PDF in MongoDB GridFS under `pdf_uploads`,
 * binding ownership metadata to `userId` for tenant isolation.
 */
export async function savePrivatePdf(userId: string, buffer: Buffer): Promise<StoredFileResult> {
  if (!SAFE_SEGMENT.test(userId)) {
    throw new ApiError(400, 'Invalid user identifier for storage', 'INVALID_USER_ID');
  }

  const bucket = getGridFsBucket();
  const objectId = new mongoose.Types.ObjectId();
  const storageRef = `${userId}/${objectId.toHexString()}.pdf`;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  await new Promise<void>((resolve, reject) => {
    const uploadStream = bucket.openUploadStreamWithId(objectId, storageRef, {
      metadata: {
        userId,
        sha256,
        contentType: 'application/pdf'
      }
    });

    uploadStream.on('error', reject);
    uploadStream.on('finish', () => resolve());
    uploadStream.end(buffer);
  });

  return {
    storageRef,
    sha256,
    fileSize: buffer.byteLength
  };
}

/**
 * Reads a private user PDF from MongoDB GridFS, verifying both the
 * GridFS ObjectId and `metadata.userId` ownership.
 */
export async function readPrivatePdf(storageRef: string): Promise<Buffer> {
  const { userId, objectId } = parseStorageRef(storageRef);
  const bucket = getGridFsBucket();

  const files = await bucket
    .find({ _id: objectId, 'metadata.userId': userId })
    .limit(1)
    .toArray();

  if (files.length === 0) {
    throw new ApiError(404, 'Stored PDF file not found', 'FILE_NOT_FOUND');
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const downloadStream = bucket.openDownloadStream(objectId);

    downloadStream.on('data', (chunk: Buffer) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    downloadStream.on('error', reject);
    downloadStream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

/**
 * Checks whether a private user PDF exists in MongoDB GridFS.
 */
export async function privatePdfExists(storageRef: string): Promise<boolean> {
  const { userId, objectId } = parseStorageRef(storageRef);
  const bucket = getGridFsBucket();

  const files = await bucket
    .find({ _id: objectId, 'metadata.userId': userId })
    .limit(1)
    .toArray();

  return files.length > 0;
}

/**
 * Permanently deletes a private user PDF and all its GridFS chunks.
 * Ignores missing files to keep deletion retries idempotent.
 */
export async function deletePrivatePdf(storageRef: string): Promise<void> {
  const { userId, objectId } = parseStorageRef(storageRef);
  const bucket = getGridFsBucket();

  const files = await bucket
    .find({ _id: objectId, 'metadata.userId': userId })
    .limit(1)
    .toArray();

  if (files.length === 0) {
    return;
  }

  await bucket.delete(objectId);
}
