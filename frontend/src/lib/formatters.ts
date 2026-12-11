import type { DocumentDto } from '@/types/api';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(date);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
}

export interface DocumentStagePresentation {
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'danger' | 'warning';
  isSpinning: boolean;
}

export function getDocumentStagePresentation(doc: DocumentDto): DocumentStagePresentation {
  if (doc.status === 'deleting') {
    return { label: 'Deleting', tone: 'warning', isSpinning: true };
  }
  if (doc.status === 'ready' && !doc.processingStage) {
    return { label: 'Ready', tone: 'success', isSpinning: false };
  }
  if (doc.status === 'failed') {
    return { label: 'Failed', tone: 'danger', isSpinning: false };
  }

  switch (doc.processingStage) {
    case 'extracting':
      return { label: 'Extracting', tone: 'info', isSpinning: true };
    case 'chunking':
      return { label: 'Chunking text', tone: 'info', isSpinning: true };
    case 'embedding':
      return { label: 'Processing embeddings', tone: 'info', isSpinning: true };
    case 'indexing':
      return { label: 'Indexing vectors', tone: 'info', isSpinning: true };
    case 'queued':
      return { label: 'Pending', tone: 'neutral', isSpinning: true };
    default:
      return doc.status === 'processing'
        ? { label: 'Extracting', tone: 'info', isSpinning: true }
        : { label: 'Pending', tone: 'neutral', isSpinning: true };
  }
}
