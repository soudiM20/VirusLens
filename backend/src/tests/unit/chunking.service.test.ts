import { describe, expect, it } from 'vitest';
import { chunkDocumentPages } from '../../services/chunking.service.js';
import { ApiError } from '../../utils/ApiError.js';

describe('chunking.service - chunkDocumentPages', () => {
  it('preserves userId, documentId, documentVersion, pageNumber, and sequential chunkIndex', () => {
    const chunks = chunkDocumentPages({
      userId: 'user-123',
      documentId: 'doc-456',
      documentVersion: 2,
      chunkSize: 120,
      chunkOverlap: 20,
      pages: [
        {
          pageNumber: 1,
          hasTable: false,
          text: 'Alpha sentence on page one. Beta sentence on page one. Gamma sentence on page one. Delta sentence on page one. Epsilon sentence on page one.'
        },
        {
          pageNumber: 2,
          hasTable: false,
          text: '   '
        },
        {
          pageNumber: 3,
          hasTable: true,
          text: 'Plan | Price\nStarter | $29\nEnterprise | $199'
        }
      ]
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);

    // Every chunk keeps exact ownership & version metadata
    for (let i = 0; i < chunks.length; i++) {
      expect(chunks[i].userId).toBe('user-123');
      expect(chunks[i].documentId).toBe('doc-456');
      expect(chunks[i].documentVersion).toBe(2);
      expect(chunks[i].chunkIndex).toBe(i);
    }

    // Page 1 chunks never bleed into Page 3 and empty Page 2 produces 0 chunks
    const page1Chunks = chunks.filter((c) => c.pageNumber === 1);
    const page2Chunks = chunks.filter((c) => c.pageNumber === 2);
    const page3Chunks = chunks.filter((c) => c.pageNumber === 3);

    expect(page1Chunks.length).toBeGreaterThanOrEqual(2);
    expect(page2Chunks).toHaveLength(0);
    expect(page3Chunks).toHaveLength(1);
    expect(page3Chunks[0].hasTable).toBe(true);
    expect(page3Chunks[0].text).toContain('Enterprise | $199');
  });

  it('produces overlapping context between consecutive chunks on the same page', () => {
    const words = Array.from({ length: 40 }, (_, i) => `token${i}`).join(' ');
    const chunks = chunkDocumentPages({
      userId: 'u1',
      documentId: 'd1',
      documentVersion: 1,
      chunkSize: 110,
      chunkOverlap: 30,
      pages: [{ pageNumber: 1, hasTable: false, text: words }]
    });

    expect(chunks.length).toBeGreaterThan(1);
    // Tail of chunk 0 should overlap with head of chunk 1
    const firstWords = chunks[0].text.split(/\s+/);
    const lastTokenOfFirst = firstWords[firstWords.length - 1];
    expect(chunks[1].text).toContain(lastTokenOfFirst);
  });

  it('rejects invalid chunkSize / chunkOverlap configuration', () => {
    expect(() =>
      chunkDocumentPages({
        userId: 'u1',
        documentId: 'd1',
        documentVersion: 1,
        chunkSize: 100,
        chunkOverlap: 100,
        pages: [{ pageNumber: 1, hasTable: false, text: 'hello world' }]
      })
    ).toThrowError(ApiError);
  });
});
