import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { UploadDropzone } from '@/components/documents/UploadDropzone';
import type { DocumentDto } from '@/types/api';

const SAMPLE_DOCS: DocumentDto[] = [
  {
    id: 'doc-1',
    userId: 'u1',
    originalFilename: 'Contract_2026.pdf',
    mimeType: 'application/pdf',
    fileSize: 204800,
    activeVersion: 2,
    latestVersion: 2,
    status: 'ready',
    processingStage: null,
    lastError: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:05:00.000Z'
  },
  {
    id: 'doc-2',
    userId: 'u1',
    originalFilename: 'Scanned_Manual.pdf',
    mimeType: 'application/pdf',
    fileSize: 1048576,
    activeVersion: null,
    latestVersion: 1,
    status: 'processing',
    processingStage: 'embedding',
    lastError: null,
    createdAt: '2026-12-10T10:06:00.000Z',
    updatedAt: '2026-12-10T10:06:30.000Z'
  },
  {
    id: 'doc-3',
    userId: 'u1',
    originalFilename: 'Corrupt.pdf',
    mimeType: 'application/pdf',
    fileSize: 1024,
    activeVersion: null,
    latestVersion: 1,
    status: 'failed',
    processingStage: null,
    lastError: 'Failed to parse PDF file',
    createdAt: '2026-12-10T10:07:00.000Z',
    updatedAt: '2026-12-10T10:07:05.000Z'
  }
];

describe('Document Dashboard components', () => {
  it('validates non-PDF files in UploadDropzone before hitting API and renders pipeline cards', async () => {
    const onUpload = vi.fn();
    render(<UploadDropzone onUpload={onUpload} activeUpload={null} showPipelineCards />);

    expect(screen.getByText('Table & OCR extraction')).toBeInTheDocument();
    expect(screen.getByText('Version-safe indexing')).toBeInTheDocument();
    expect(screen.getByText('Private & isolated')).toBeInTheDocument();

    const input = screen.getByLabelText(/Upload PDF document/i);
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [badFile] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(/Only \.pdf documents are supported/i);
    expect(onUpload).not.toHaveBeenCalled();

    const goodFile = new File(['%PDF-1.7'], 'valid.pdf', { type: 'application/pdf' });
    onUpload.mockResolvedValue({});
    fireEvent.change(input, { target: { files: [goodFile] } });

    await waitFor(() => {
      expect(onUpload).toHaveBeenCalledWith(goodFile);
    });
  });

  it('renders processing stages, versions, and action callbacks in DocumentTable', () => {
    const onViewDetails = vi.fn();
    const onReplace = vi.fn();
    const onRetry = vi.fn();
    const onDelete = vi.fn();

    render(
      <DocumentTable
        documents={SAMPLE_DOCS}
        onViewDetails={onViewDetails}
        onReplace={onReplace}
        onRetry={onRetry}
        onDelete={onDelete}
      />
    );

    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Processing embeddings')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('v2 active')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Contract_2026.pdf'));
    expect(onViewDetails).toHaveBeenCalledWith(SAMPLE_DOCS[0]);

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledWith(SAMPLE_DOCS[2]);
  });
});
