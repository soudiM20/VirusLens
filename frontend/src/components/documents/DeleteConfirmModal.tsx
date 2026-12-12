'use client';

import { AlertTriangle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ApiClientError } from '@/lib/apiClient';
import type { DocumentDto } from '@/types/api';

export function DeleteConfirmModal({
  document: doc,
  onClose,
  onConfirm
}: {
  document: DocumentDto | null;
  onClose: () => void;
  onConfirm: (id: string) => Promise<unknown>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (doc) {
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [doc]);

  async function handleDelete() {
    if (!doc) return;
    setDeleting(true);
    setError(null);
    try {
      await onConfirm(doc.id);
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete document.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="delete-doc-title"
      className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl"
    >
      {doc && (
        <div className="p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 id="delete-doc-title" className="text-base font-semibold text-slate-900">
                Permanently delete document?
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                <strong className="font-medium text-slate-900">{doc.originalFilename}</strong>{' '}
                and all of its versions, stored PDF files, and vector embeddings will be permanently erased.
              </p>
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <Alert tone="error">{error}</Alert>
            </div>
          )}

          <div className="mt-6 flex justify-end gap-2">
            {/* autoFocus on safe Cancel action per accessibility guidance */}
            <Button
              variant="secondary"
              autoFocus
              onClick={onClose}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete} isLoading={deleting}>
              Delete permanently
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
