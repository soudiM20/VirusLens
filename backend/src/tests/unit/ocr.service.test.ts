import { describe, expect, it, vi } from 'vitest';
import { extractPdfPages } from '../../services/pdf.service.js';
import type { OcrSession } from '../../services/ocr.service.js';
import { createMixedScannedPdf } from '../helpers/pdfFixtures.js';

describe('pdf.service OCR fallback', () => {
  it('applies OCR only to sparse/scanned pages and preserves original page numbers', async () => {
    const pdfBuffer = await createMixedScannedPdf([
      { kind: 'text', text: 'Page 1 has plenty of native selectable PDF text already extracted.' },
      { kind: 'scanned', text: 'SCANNED INVOICE #9941' },
      { kind: 'text', text: 'Page 3 also has full native selectable PDF text content.' }
    ]);

    const recognizeSpy = vi.fn(async () => 'SCANNED INVOICE #9941 Total $450');
    const terminateSpy = vi.fn(async () => undefined);
    const sessionFactory = async (): Promise<OcrSession> => ({
      recognize: recognizeSpy,
      terminate: terminateSpy
    });

    const result = await extractPdfPages(pdfBuffer, {
      ocrEnabled: true,
      maxOcrPages: 10,
      minPageCharsForOcr: 30,
      ocrSessionFactory: sessionFactory
    });

    // Only page 2 needed OCR; pages 1 and 3 skipped OCR
    expect(recognizeSpy).toHaveBeenCalledTimes(1);
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(result.metadata.pageCount).toBe(3);
    expect(result.metadata.ocrPagesUsed).toBe(1);
    expect(result.metadata.ocrPageNumbers).toEqual([2]);
    expect(result.metadata.extractor).toBe('pdfjs-dist+tesseract');
    expect(result.metadata.isScannedLikely).toBe(true);

    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('Page 1 has plenty of native');
    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.pages[1].text).toContain('SCANNED INVOICE #9941 Total $450');
    expect(result.pages[2].pageNumber).toBe(3);
    expect(result.pages[2].text).toContain('Page 3 also has full native');
  });

  it('enforces maxOcrPages limit instead of silently skipping pages', async () => {
    const pdfBuffer = await createMixedScannedPdf([
      { kind: 'scanned', text: 'SCAN PAGE 1' },
      { kind: 'scanned', text: 'SCAN PAGE 2' },
      { kind: 'scanned', text: 'SCAN PAGE 3' }
    ]);

    const terminateSpy = vi.fn(async () => undefined);
    const sessionFactory = async (): Promise<OcrSession> => ({
      recognize: async () => 'Recovered scanned text',
      terminate: terminateSpy
    });

    await expect(
      extractPdfPages(pdfBuffer, {
        ocrEnabled: true,
        maxOcrPages: 2,
        ocrSessionFactory: sessionFactory
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'OCR_PAGE_LIMIT_EXCEEDED'
    });

    expect(terminateSpy).toHaveBeenCalledTimes(1);
  });

  it('fails explicitly with OCR_FAILED when OCR throws an error', async () => {
    const pdfBuffer = await createMixedScannedPdf([{ kind: 'scanned', text: 'SCAN PAGE 1' }]);

    const terminateSpy = vi.fn(async () => undefined);
    const sessionFactory = async (): Promise<OcrSession> => ({
      recognize: async () => {
        throw new Error('WASM worker crashed');
      },
      terminate: terminateSpy
    });

    await expect(
      extractPdfPages(pdfBuffer, {
        ocrEnabled: true,
        ocrSessionFactory: sessionFactory
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'OCR_FAILED'
    });

    expect(terminateSpy).toHaveBeenCalledTimes(1);
  });
});
