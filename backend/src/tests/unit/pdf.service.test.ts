import { describe, expect, it } from 'vitest';
import { extractPdfPages } from '../../services/pdf.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { createLongTestPdf, createMultiPageTestPdf } from '../helpers/pdfFixtures.js';

describe('pdf.service - extractPdfPages', () => {
  it('extracts text page-by-page, preserves page numbers, handles empty pages, and formats tables', async () => {
    const pdfBuffer = await createMultiPageTestPdf();
    const result = await extractPdfPages(pdfBuffer);

    expect(result.metadata.pageCount).toBe(3);
    expect(result.metadata.nonEmptyPageCount).toBe(2);
    expect(result.metadata.emptyPageNumbers).toEqual([2]);
    expect(result.metadata.tablePagesCount).toBe(1);
    expect(result.metadata.isScannedLikely).toBe(false);

    expect(result.pages).toHaveLength(3);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('ViralLens Security Policy');
    expect(result.pages[0].hasTable).toBe(false);

    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.pages[1].text).toBe('');

    expect(result.pages[2].pageNumber).toBe(3);
    expect(result.pages[2].hasTable).toBe(true);
    expect(result.pages[2].text).toContain('Plan | Monthly Price | Seats');
    expect(result.pages[2].text).toContain('Enterprise | $199 | 50');
  });

  it('handles multi-page documents cleanly while preserving every page index', async () => {
    const pdfBuffer = await createLongTestPdf(15);
    const result = await extractPdfPages(pdfBuffer);

    expect(result.metadata.pageCount).toBe(15);
    expect(result.metadata.nonEmptyPageCount).toBe(15);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('page 1');
    expect(result.pages[14].pageNumber).toBe(15);
    expect(result.pages[14].text).toContain('page 15');
  });

  it('rejects malformed PDFs with a clean ApiError', async () => {
    const malformed = Buffer.from('%PDF-1.7\n%%corrupted-binary-payload-not-valid', 'utf8');
    await expect(extractPdfPages(malformed)).rejects.toBeInstanceOf(ApiError);
  });
});
