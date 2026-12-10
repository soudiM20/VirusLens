import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import type { ExtractedPage } from './chunking.service.js';
import {
  createTesseractOcrSession,
  NodeCanvasFactory,
  renderPdfPageToPng,
  type OcrSession,
  type OcrSessionFactory
} from './ocr.service.js';

export interface PdfExtractionOptions {
  ocrEnabled?: boolean;
  maxOcrPages?: number;
  minPageCharsForOcr?: number;
  ocrSessionFactory?: OcrSessionFactory;
}

export interface PdfExtractionResult {
  pages: ExtractedPage[];
  metadata: {
    pageCount: number;
    nonEmptyPageCount: number;
    emptyPageNumbers: number[];
    tablePagesCount: number;
    totalCharacters: number;
    extractor: string;
    isScannedLikely: boolean;
    ocrPagesUsed: number;
    ocrPageNumbers: number[];
  };
}

interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function isTextItem(item: unknown): item is {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
} {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as { str: unknown }).str === 'string' &&
    'transform' in item &&
    Array.isArray((item as { transform: unknown }).transform)
  );
}

/**
 * Reconstructs visual lines and table columns from PDF text items using (x, y) coordinates.
 * Large horizontal gaps between items on the same row are rendered with ` | ` delimiters
 * so tabular relationships remain intact after text extraction and chunking.
 */
function reconstructPageLayout(rawItems: unknown[]): { text: string; hasTable: boolean } {
  const positioned: PositionedText[] = [];

  for (const raw of rawItems) {
    if (!isTextItem(raw)) continue;
    // pdfjs-dist synthesizes whitespace-only spacer items across column gaps;
    // skipping them preserves the true horizontal gap between adjacent cells.
    if (raw.str.trim().length === 0) continue;

    const x = Number(raw.transform[4] ?? 0);
    const y = Number(raw.transform[5] ?? 0);
    const scaleY = Math.abs(Number(raw.transform[3] ?? 10));
    const height = Math.max(6, Number(raw.height ?? scaleY) || 10);
    const width = Math.max(0, Number(raw.width ?? 0));

    positioned.push({ str: raw.str, x, y, width, height });
  }

  if (positioned.length === 0) {
    return { text: '', hasTable: false };
  }

  // PDF coordinates start at bottom-left, so higher y is higher on the page
  positioned.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 2.5) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  // Group items into visual lines by y-coordinate proximity
  const lines: PositionedText[][] = [];
  for (const item of positioned) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine) {
      lines.push([item]);
      continue;
    }

    const lineY = lastLine[0].y;
    const tolerance = Math.max(2.5, lastLine[0].height * 0.4);
    if (Math.abs(item.y - lineY) <= tolerance) {
      lastLine.push(item);
    } else {
      lines.push([item]);
    }
  }

  const formattedLines: string[] = [];
  let multiColumnRows = 0;

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);

    let rowText = '';
    let rowColumns = 1;
    let prev: PositionedText | null = null;

    for (const item of line) {
      const piece = item.str;
      if (!prev) {
        rowText += piece;
        prev = item;
        continue;
      }

      const prevEnd = prev.x + prev.width;
      const gap = item.x - prevEnd;
      const avgCharWidth = prev.width > 0 ? prev.width / Math.max(1, prev.str.length) : 5;
      const columnGapThreshold = Math.max(14, avgCharWidth * 2.8);
      const wordGapThreshold = Math.max(1.5, avgCharWidth * 0.25);

      if (gap > columnGapThreshold && rowText.trim().length > 0 && piece.trim().length > 0) {
        rowText = rowText.trimEnd() + ' | ' + piece.trimStart();
        rowColumns++;
      } else if (gap > wordGapThreshold && !rowText.endsWith(' ') && !piece.startsWith(' ')) {
        rowText += ' ' + piece;
      } else {
        rowText += piece;
      }

      prev = item;
    }

    const cleanedRow = rowText.trim();
    if (cleanedRow.length > 0) {
      formattedLines.push(cleanedRow);
      if (rowColumns >= 2) {
        multiColumnRows++;
      }
    }
  }

  const text = formattedLines.join('\n').trim();
  const hasTable = multiColumnRows >= 2;
  return { text, hasTable };
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function extractPdfPages(
  buffer: Buffer,
  options: PdfExtractionOptions = {}
): Promise<PdfExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new ApiError(400, 'Cannot extract text from an empty PDF buffer', 'EMPTY_FILE');
  }

  const ocrEnabled = options.ocrEnabled ?? true;
  const maxOcrPages = options.maxOcrPages ?? env.MAX_OCR_PAGES;
  const minPageCharsForOcr = options.minPageCharsForOcr ?? env.OCR_MIN_PAGE_CHARS;
  const ocrSessionFactory = options.ocrSessionFactory ?? createTesseractOcrSession;

  // pdfjs-dist v5 expects an explicit Uint8Array (not a Node Buffer subclass)
  const uint8Data = Uint8Array.from(buffer);

  const loadingTask = getDocument({
    data: uint8Data,
    verbosity: VerbosityLevel.ERRORS,
    disableFontFace: true,
    CanvasFactory: NodeCanvasFactory as unknown as Record<string, unknown>
  });

  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;
  let ocrSession: OcrSession | null = null;

  try {
    pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;
    const pages: ExtractedPage[] = [];
    const emptyPageNumbers: number[] = [];
    const ocrPageNumbers: number[] = [];
    let nonEmptyPageCount = 0;
    let tablePagesCount = 0;
    let totalCharacters = 0;
    let nativeInsufficientPages = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await pdfDoc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        let { text, hasTable } = reconstructPageLayout(content.items as unknown[]);
        const nonWhitespaceLen = text.replace(/\s+/g, '').length;

        if (ocrEnabled && nonWhitespaceLen < minPageCharsForOcr) {
          const opList = await page.getOperatorList();
          const hasRenderableContent = opList.fnArray.length > 0;

          if (hasRenderableContent) {
            nativeInsufficientPages++;
            if (ocrPageNumbers.length >= maxOcrPages) {
              throw new ApiError(
                422,
                `Document requires OCR on more than the allowed limit of ${maxOcrPages} pages`,
                'OCR_PAGE_LIMIT_EXCEEDED'
              );
            }

            if (!ocrSession) {
              ocrSession = await ocrSessionFactory();
            }

            const pngBuffer = await renderPdfPageToPng(page as unknown as Parameters<typeof renderPdfPageToPng>[0]);
            let ocrText: string;
            try {
              ocrText = (await ocrSession.recognize(pngBuffer)).trim();
            } catch (ocrErr) {
              const ocrMsg = ocrErr instanceof Error ? ocrErr.message : 'OCR worker error';
              throw new ApiError(
                422,
                `OCR extraction failed on page ${pageNumber}: ${ocrMsg}`,
                'OCR_FAILED'
              );
            }

            ocrPageNumbers.push(pageNumber);
            if (ocrText.replace(/\s+/g, '').length > nonWhitespaceLen) {
              text = ocrText;
              hasTable = false;
            }
          }
        }

        pages.push({ pageNumber, text, hasTable });

        if (text.length === 0) {
          emptyPageNumbers.push(pageNumber);
        } else {
          nonEmptyPageCount++;
          totalCharacters += text.length;
        }

        if (hasTable) {
          tablePagesCount++;
        }
      } finally {
        page.cleanup();
      }

      // Yield between pages so long PDFs do not block the Express event loop
      if (pageNumber < pageCount) {
        await yieldToEventLoop();
      }
    }

    const isScannedLikely =
      pageCount > 0 &&
      (ocrPageNumbers.length > 0 ||
        nonEmptyPageCount === 0 ||
        (nativeInsufficientPages + emptyPageNumbers.length) / pageCount >= 0.75);

    return {
      pages,
      metadata: {
        pageCount,
        nonEmptyPageCount,
        emptyPageNumbers,
        tablePagesCount,
        totalCharacters,
        extractor: ocrPageNumbers.length > 0 ? 'pdfjs-dist+tesseract' : 'pdfjs-dist',
        isScannedLikely,
        ocrPagesUsed: ocrPageNumbers.length,
        ocrPageNumbers
      }
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'Malformed or unreadable PDF';
    throw new ApiError(400, `Failed to parse PDF file: ${message}`, 'INVALID_PDF');
  } finally {
    if (ocrSession) {
      await ocrSession.terminate().catch(() => undefined);
    }
    if (pdfDoc) {
      await pdfDoc.destroy();
    }
  }
}
