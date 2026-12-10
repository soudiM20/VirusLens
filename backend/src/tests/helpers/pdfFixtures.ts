import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function createMultiPageTestPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Page 1: Regular policy text
  const p1 = doc.addPage([600, 800]);
  p1.drawText('ViralLens Security Policy', { x: 50, y: 740, size: 18, font });
  p1.drawText('All uploaded contracts remain strictly private to the uploading account.', {
    x: 50,
    y: 700,
    size: 12,
    font
  });

  // Page 2: Intentionally blank page
  doc.addPage([600, 800]);

  // Page 3: Tabular pricing data laid out by x-columns
  const p3 = doc.addPage([600, 800]);
  p3.drawText('Plan', { x: 50, y: 740, size: 12, font });
  p3.drawText('Monthly Price', { x: 240, y: 740, size: 12, font });
  p3.drawText('Seats', { x: 430, y: 740, size: 12, font });

  p3.drawText('Starter', { x: 50, y: 715, size: 12, font });
  p3.drawText('$29', { x: 240, y: 715, size: 12, font });
  p3.drawText('5', { x: 430, y: 715, size: 12, font });

  p3.drawText('Enterprise', { x: 50, y: 690, size: 12, font });
  p3.drawText('$199', { x: 240, y: 690, size: 12, font });
  p3.drawText('50', { x: 430, y: 690, size: 12, font });

  return Buffer.from(await doc.save());
}

export async function createLongTestPdf(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`Section ${i}: Annual Compliance Review`, { x: 50, y: 740, size: 14, font });
    page.drawText(
      `This paragraph belongs exclusively to page ${i} and verifies page-level citation integrity.`,
      { x: 50, y: 700, size: 11, font }
    );
  }

  return Buffer.from(await doc.save());
}

export async function createSinglePageTextPdf(title: string, body: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText(title, { x: 50, y: 740, size: 16, font });
  page.drawText(body, { x: 50, y: 700, size: 12, font });
  return Buffer.from(await doc.save());
}

/**
 * Generates a PDF whose specified pages contain ONLY raster PNG images (zero selectable PDF text),
 * simulating scanned pages alongside optional native-text pages.
 */
export async function createMixedScannedPdf(
  pages: Array<{ kind: 'text' | 'scanned'; text: string }>
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const spec of pages) {
    const page = doc.addPage([600, 800]);
    if (spec.kind === 'text') {
      page.drawText(spec.text, { x: 50, y: 740, size: 14, font });
    } else {
      const canvas = createCanvas(600, 200);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 600, 200);
      ctx.fillStyle = '#000000';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(spec.text, 30, 100);
      const pngBuffer = canvas.toBuffer('image/png');
      const pngImage = await doc.embedPng(pngBuffer);
      page.drawImage(pngImage, { x: 40, y: 550, width: 520, height: 170 });
    }
  }

  return Buffer.from(await doc.save());
}
