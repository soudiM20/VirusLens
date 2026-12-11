'use client';

import { FileUp, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ApiClientError } from '@/lib/apiClient';
import type { DocumentDto } from '@/types/api';

export function ReplaceDocumentModal({
  document: doc,
  onClose,
  onReplace
}: {
  document: DocumentDto | null;
  onClose: () => void;
  onReplace: (id: string, file: File) => Promise<unknown>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (doc) {
      setSelectedFile(null);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [doc]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!doc) return;
    if (!selectedFile) {
      setError('Please select a replacement PDF file.');
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setError('Only .pdf files are supported.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onReplace(doc.id, selectedFile);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to replace document.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="replace-doc-title"
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl"
    >
      {doc && (
        <form onSubmit={handleSubmit}>
          <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h1 id="replace-doc-title" className="text-base font-semibold text-slate-900">
                Upload new version
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Replacing &ldquo;{doc.originalFilename}&rdquo; (currently v{doc.activeVersion ?? doc.latestVersion}).
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close replace dialog"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5">
            <p className="text-xs leading-relaxed text-slate-600">
              The previous active version stays searchable until the new version finishes
              extraction, embedding, and vector cutover.
            </p>

            {error && <Alert tone="error">{error}</Alert>}

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:border-slate-400">
              <FileUp className="h-5 w-5 text-slate-500" aria-hidden="true" />
              <span className="mt-2 text-sm font-medium text-slate-800">
                {selectedFile ? selectedFile.name : 'Choose replacement PDF'}
              </span>
              <span className="mt-0.5 text-xs text-slate-500">PDF up to 25 MB</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-3.5">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              Upload v{doc.latestVersion + 1}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
