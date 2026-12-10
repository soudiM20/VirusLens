import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  hasTable: boolean;
}

export interface ChunkDocumentInput {
  userId: string;
  documentId: string;
  documentVersion: number;
  pages: ExtractedPage[];
  chunkSize?: number;
  chunkOverlap?: number;
}

export interface DocumentChunk {
  userId: string;
  documentId: string;
  documentVersion: number;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  hasTable: boolean;
}

function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findBestSplitEnd(text: string, start: number, maxEnd: number): number {
  const minBoundary = start + Math.floor((maxEnd - start) * 0.65);

  const paragraphBreak = text.lastIndexOf('\n\n', maxEnd);
  if (paragraphBreak >= minBoundary) {
    return paragraphBreak + 2;
  }

  const lineBreak = text.lastIndexOf('\n', maxEnd);
  if (lineBreak >= minBoundary) {
    return lineBreak + 1;
  }

  for (const sep of ['. ', '? ', '! ']) {
    const sentenceBreak = text.lastIndexOf(sep, maxEnd);
    if (sentenceBreak >= minBoundary) {
      return sentenceBreak + sep.length;
    }
  }

  const wordBreak = text.lastIndexOf(' ', maxEnd);
  if (wordBreak >= minBoundary) {
    return wordBreak + 1;
  }

  return maxEnd;
}

function findCleanOverlapStart(
  text: string,
  prevStart: number,
  splitEnd: number,
  chunkOverlap: number
): number {
  if (chunkOverlap === 0) {
    return splitEnd;
  }

  let candidate = Math.max(prevStart + 1, splitEnd - chunkOverlap);
  if (candidate <= prevStart) {
    return splitEnd;
  }

  // If candidate lands in the middle of a word, advance to next whitespace + 1
  if (candidate > 0 && !/\s/.test(text[candidate - 1]) && !/\s/.test(text[candidate] ?? '')) {
    const nextSpace = text.indexOf(' ', candidate);
    const nextNewline = text.indexOf('\n', candidate);
    const candidates = [nextSpace, nextNewline].filter((idx) => idx !== -1 && idx < splitEnd);
    if (candidates.length > 0) {
      candidate = Math.min(...candidates) + 1;
    }
  }

  return candidate > prevStart ? candidate : splitEnd;
}

function chunkSinglePage(text: string, chunkSize: number, chunkOverlap: number): string[] {
  if (text.length <= chunkSize) {
    return [text];
  }

  const slices: string[] = [];
  let start = 0;

  while (start < text.length) {
    const maxEnd = Math.min(start + chunkSize, text.length);
    const splitEnd = maxEnd < text.length ? findBestSplitEnd(text, start, maxEnd) : maxEnd;
    const piece = text.slice(start, splitEnd).trim();

    if (piece.length > 0) {
      slices.push(piece);
    }

    if (splitEnd >= text.length) {
      break;
    }

    start = findCleanOverlapStart(text, start, splitEnd, chunkOverlap);
    while (start < text.length && /\s/.test(text[start])) {
      start++;
    }
  }

  return slices;
}

export function chunkDocumentPages(input: ChunkDocumentInput): DocumentChunk[] {
  const chunkSize = input.chunkSize ?? env.CHUNK_SIZE;
  const chunkOverlap = input.chunkOverlap ?? env.CHUNK_OVERLAP;

  if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new ApiError(500, 'chunkSize must be a positive integer', 'INVALID_CHUNK_CONFIG');
  }
  if (!Number.isInteger(chunkOverlap) || chunkOverlap < 0 || chunkOverlap >= chunkSize) {
    throw new ApiError(
      500,
      'chunkOverlap must be >= 0 and strictly less than chunkSize',
      'INVALID_CHUNK_CONFIG'
    );
  }

  const sortedPages = [...input.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const chunks: DocumentChunk[] = [];
  let chunkIndex = 0;

  for (const page of sortedPages) {
    const normalized = normalizePageText(page.text);
    if (!normalized) {
      continue;
    }

    const pageSlices = chunkSinglePage(normalized, chunkSize, chunkOverlap);
    for (const slice of pageSlices) {
      chunks.push({
        userId: input.userId,
        documentId: input.documentId,
        documentVersion: input.documentVersion,
        pageNumber: page.pageNumber,
        chunkIndex,
        text: slice,
        hasTable: page.hasTable || slice.includes(' | ')
      });
      chunkIndex++;
    }
  }

  return chunks;
}
