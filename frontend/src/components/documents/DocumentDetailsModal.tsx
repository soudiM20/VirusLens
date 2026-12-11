'use client';

import { ExternalLink, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DocumentStatusBadge } from '@/components/documents/DocumentStatusBadge';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ApiClientError } from '@/lib/apiClient';
import { formatBytes, formatDateTime } from '@/lib/formatters';
import { documentService } from '@/services/document.service';
import type { DocumentDto, DocumentVersionDto } from '@/types/api';

export function DocumentDetailsModal({
  document: doc,
  onClose
}: {
  document: DocumentDto | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [versions, setVersions] = useState<DocumentVersionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (doc) {
      if (!dialog.open) dialog.showModal();
      setLoading(true);
      setError(null);
      documentService
        .getVersions(doc.id)
        .then((res) => setVersions(res.versions))
        .catch((err) => {
          setError(
            err instanceof ApiClientError ? err.message : 'Failed to load version history'
          );
        })
        .finally(() => setLoading(false));
    } else if (dialog.open) {
      dialog.close();
    }
  }, [doc]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="doc-details-title"
      className="m-auto w-[min(94vw,40rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl"
    >
      {doc && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div className="min-w-0">
              <h1
                id="doc-details-title"
                className="truncate text-base font-semibold text-slate-900"
              >
                {doc.originalFilename}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <DocumentStatusBadge doc={doc} />
                <span>{formatBytes(doc.fileSize)}</span>
                <span>Updated {formatDateTime(doc.updatedAt)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close document details"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {doc.lastError && (
              <Alert tone="error">
                <strong>Latest processing error:</strong> {doc.lastError}
              </Alert>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-4">
              <div>
                <p className="text-slate-500">Active version</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {doc.activeVersion ? `v${doc.activeVersion}` : 'None'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Latest upload</p>
                <p className="mt-1 font-semibold text-slate-900">v{doc.latestVersion}</p>
              </div>
              <div>
                <p className="text-slate-500">File size</p>
                <p className="mt-1 font-semibold text-slate-900">{formatBytes(doc.fileSize)}</p>
              </div>
              <div>
                <p className="text-slate-500">PDF access</p>
                <a
                  href={documentService.getFileUrl(doc.id, doc.activeVersion ?? doc.latestVersion)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-semibold text-slate-900 underline underline-offset-2"
                >
                  Open PDF
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-slate-900">Version history</h2>
              {loading ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Loading versions...</span>
                </div>
              ) : error ? (
                <div className="mt-3">
                  <Alert tone="error">{error}</Alert>
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            v{ver.versionNumber}
                          </span>
                          <span className="text-slate-500">{ver.originalFilename}</span>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-700">
                          {ver.status}
                        </span>
                      </div>
                      {ver.extractionMetadata && (
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-500">
                          <span>Pages: {ver.extractionMetadata.pageCount}</span>
                          <span>Chunks: {ver.extractionMetadata.chunkCount}</span>
                          <span>Table pages: {ver.extractionMetadata.tablePagesCount}</span>
                          <span>OCR pages: {ver.extractionMetadata.ocrPagesUsed}</span>
                          <span>Extractor: {ver.extractionMetadata.extractor}</span>
                        </div>
                      )}
                      {ver.errorMessage && (
                        <p className="mt-2 text-rose-600">{ver.errorMessage}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 px-6 py-3">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
