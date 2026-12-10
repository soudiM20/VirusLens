import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { createWorker } from 'tesseract.js';
import { ApiError } from '../utils/ApiError.js';

export interface OcrSession {
  recognize(imageBuffer: Buffer): Promise<string>;
  terminate(): Promise<void>;
}

export type OcrSessionFactory = () => Promise<OcrSession>;

type NodeCanvasContext = ReturnType<Canvas['getContext']>;

export class NodeCanvasFactory {
  create(width: number, height: number): {
    canvas: Canvas;
    context: NodeCanvasContext;
  } {
    const safeWidth = Math.max(1, Math.ceil(width));
    const safeHeight = Math.max(1, Math.ceil(height));
    const canvas = createCanvas(safeWidth, safeHeight);
    const context = canvas.getContext('2d');
    return { canvas, context };
  }

  reset(
    canvasAndContext: {
      canvas: Canvas;
      context: NodeCanvasContext;
    },
    width: number,
    height: number
  ): void {
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }

  destroy(canvasAndContext: {
    canvas: Canvas | null;
    context: unknown;
  }): void {
    if (canvasAndContext.canvas) {
      canvasAndContext.canvas.width = 0;
      canvasAndContext.canvas.height = 0;
      canvasAndContext.canvas = null;
    }
    canvasAndContext.context = null;
  }
}

export async function createTesseractOcrSession(): Promise<OcrSession> {
  const worker = await createWorker('eng');
  return {
    async recognize(imageBuffer: Buffer): Promise<string> {
      const result = await worker.recognize(imageBuffer);
      return (result.data.text ?? '').trim();
    },
    async terminate(): Promise<void> {
      await worker.terminate();
    }
  };
}

export async function renderPdfPageToPng(
  page: {
    getViewport(params: { scale: number }): { width: number; height: number };
    render(params: Record<string, unknown>): { promise: Promise<void> };
  },
  scale = 2.0
): Promise<Buffer> {
  const viewport = page.getViewport({ scale });
  const factory = new NodeCanvasFactory();
  const canvasAndContext = factory.create(viewport.width, viewport.height);

  try {
    // Fill white background so transparent PDFs don't render black onto PNG
    canvasAndContext.context.fillStyle = '#ffffff';
    canvasAndContext.context.fillRect(
      0,
      0,
      canvasAndContext.canvas.width,
      canvasAndContext.canvas.height
    );

    const renderTask = page.render({
      canvas: null,
      canvasContext: canvasAndContext.context,
      viewport
    });
    await renderTask.promise;

    return canvasAndContext.canvas.toBuffer('image/png');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to render PDF page for OCR';
    throw new ApiError(422, `PDF page rasterization failed: ${message}`, 'OCR_RENDER_FAILED');
  } finally {
    factory.destroy(canvasAndContext);
  }
}
