'use client';

import { FileText, Layers, Loader2, ShieldCheck, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import type { ActiveUploadState } from '@/hooks/useDocuments';
import { ApiClientError } from '@/lib/apiClient';

const MAX_SIZE_BYTES = 25 * 1024 * 1024;

export function UploadDropzone({
  onUpload,
  activeUpload,
  showPipelineCards = false
}: {
  onUpload: (file: File) => Promise<unknown>;
  activeUpload: ActiveUploadState | null;
  showPipelineCards?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  async function processFile(file: File) {
    setUploadError(null);
    setUploadNotice(null);

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadError('Only .pdf documents are supported.');
      return;
    }
    if (file.size === 0) {
      setUploadError('The selected PDF file is empty.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setUploadError('File exceeds the 25 MB upload limit.');
      return;
    }

    try {
      await onUpload(file);
      setUploadNotice(
        `"${file.name}" uploaded. Extraction and vector indexing are running in the background.`
      );
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'PDF upload failed. Please try again.';
      setUploadError(msg);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processFile(file);
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  const isUploading = activeUpload !== null;

  return (
    <div className="space-y-4">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
          isDragging
            ? 'border-blue-600 bg-blue-50/90'
            : 'border-blue-300/80 bg-sky-50/60 hover:border-blue-400 hover:bg-sky-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Upload PDF document"
        />

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm ring-4 ring-blue-100">
          {isUploading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-5 w-5" aria-hidden="true" />
          )}
        </div>

        {isUploading ? (
          <div className="mx-auto mt-4 max-w-xs">
            <p className="truncate text-sm font-semibold text-slate-900">
              Uploading {activeUpload.filename}... {activeUpload.progress}%
            </p>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-blue-100">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${activeUpload.progress}%` }}
              />
            </div>
          </div>
        ) : (
          <>
            <p className="mt-4 text-base font-semibold text-slate-900">
              Drop PDF files here
            </p>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Extract text, tables, and scanned pages automatically—then chat with verified page citations.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="primary"
                size="md"
                onClick={() => inputRef.current?.click()}
              >
                Upload document
              </Button>
              <span className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200">
                PDF · Max 25 MB
              </span>
            </div>
          </>
        )}
      </div>

      {showPipelineCards && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-900">Table &amp; OCR extraction</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Preserves page numbers, column tables, and scanned PDF pages.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-900">Version-safe indexing</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Only active document versions are queried; old drafts never leak.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-900">Private &amp; isolated</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Per-user storage, Atlas Vector Search tenant filters, and prompt-injection defense.
              </p>
            </div>
          </div>
        </div>
      )}

      {uploadError && (
        <Alert tone="error" onDismiss={() => setUploadError(null)}>
          {uploadError}
        </Alert>
      )}
      {uploadNotice && (
        <Alert tone="info" onDismiss={() => setUploadNotice(null)}>
          {uploadNotice}
        </Alert>
      )}
    </div>
  );
}
