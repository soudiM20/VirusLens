import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;

function getStorageRoot(): string {
  const configured = process.env.UPLOAD_DIR || env.UPLOAD_DIR;
  return path.resolve(configured);
}

function resolveSafePath(storageRef: string): string {
  const root = getStorageRoot();
  const normalized = storageRef.replace(/\\/g, '/');
  const resolved = path.resolve(root, normalized);

  if (!resolved.startsWith(root + path.sep)) {
    throw new ApiError(400, 'Invalid storage reference', 'INVALID_STORAGE_REF');
  }
  return resolved;
}

export interface StoredFileResult {
  storageRef: string;
  sha256: string;
  fileSize: number;
}

export async function savePrivatePdf(userId: string, buffer: Buffer): Promise<StoredFileResult> {
  if (!SAFE_SEGMENT.test(userId)) {
    throw new ApiError(400, 'Invalid user identifier for storage', 'INVALID_USER_ID');
  }

  const fileId = crypto.randomUUID();
  const storageRef = `${userId}/${fileId}.pdf`;
  const targetPath = resolveSafePath(storageRef);

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer, { flag: 'wx' });

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    storageRef,
    sha256,
    fileSize: buffer.byteLength
  };
}

export async function readPrivatePdf(storageRef: string): Promise<Buffer> {
  const targetPath = resolveSafePath(storageRef);
  return fs.readFile(targetPath);
}

export async function deletePrivatePdf(storageRef: string): Promise<void> {
  const targetPath = resolveSafePath(storageRef);
  try {
    await fs.unlink(targetPath);
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code !== 'ENOENT') {
      throw err;
    }
  }
}
