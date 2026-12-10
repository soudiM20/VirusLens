import path from 'node:path';
import { ApiError } from './ApiError.js';

const PDF_MAGIC_PREFIX = '%PDF-';
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'application/x-pdf']);

/**
 * Checks whether a buffer begins with the `%PDF-` header (allowing an optional
 * UTF-8 BOM or up to 16 bytes of leading whitespace per lenient PDF spec).
 */
export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) {
    return false;
  }

  let offset = 0;
  // Strip UTF-8 BOM if present
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    offset = 3;
  }

  const head = buffer.subarray(offset, Math.min(buffer.length, offset + 24)).toString('latin1');
  return head.trimStart().startsWith(PDF_MAGIC_PREFIX);
}

/**
 * Sanitizes a user-supplied filename for display/metadata storage only.
 * Disk storage must never use this string directly.
 */
export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'document.pdf');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return 'document.pdf';
  }
  return cleaned.slice(0, 255);
}

export function validateUploadedPdf(file: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}): string {
  if (!file.buffer || file.size === 0 || file.buffer.length === 0) {
    throw new ApiError(400, 'Uploaded PDF file is empty', 'EMPTY_FILE');
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext !== '.pdf') {
    throw new ApiError(400, 'Only .pdf files are allowed', 'INVALID_FILE_EXTENSION');
  }

  if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    throw new ApiError(400, 'Invalid file MIME type. Expected application/pdf', 'INVALID_MIME_TYPE');
  }

  if (!hasPdfMagicBytes(file.buffer)) {
    throw new ApiError(
      400,
      'Invalid PDF file signature. File content does not match PDF format',
      'INVALID_PDF_MAGIC_BYTES'
    );
  }

  return sanitizeFilename(file.originalname);
}
