'use client';

import { Files, Loader2, RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentDetailsModal } from '@/components/documents/DocumentDetailsModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { ReplaceDocumentModal } from '@/components/documents/ReplaceDocumentModal';
import { UploadDropzone } from '@/components/documents/UploadDropzone';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { ApiClientError } from '@/lib/apiClient';
import type { DocumentDto } from '@/types/api';

type StatusTab = 'all' | 'ready' | 'processing' | 'failed';

export default function DocumentsPage() {
  const { documentsState } = useWorkspace();
  const {
    documents,
    isLoading,
    hasInFlight,
    error,
    setError,
    activeUpload,
    refreshDocuments,
    uploadDocument,
    replaceDocument,
    retryDocument,
    deleteDocument
  } = documentsState;

  const [query, setQuery] = useState('');
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const [detailsDoc, setDetailsDoc] = useState<DocumentDto | null>(null);
  const [replaceDoc, setReplaceDoc] = useState<DocumentDto | null>(null);
  const [deleteDoc, setDeleteDoc] = useState<DocumentDto | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      all: documents.length,
      ready: documents.filter((d) => d.status === 'ready').length,
      processing: documents.filter(
        (d) => d.status === 'pending' || d.status === 'processing'
      ).length,
      failed: documents.filter((d) => d.status === 'failed' || Boolean(d.lastError)).length
    }),
    [documents]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((d) => {
      if (statusTab === 'ready' && d.status !== 'ready') return false;
      if (
        statusTab === 'processing' &&
        d.status !== 'pending' &&
        d.status !== 'processing'
      ) {
        return false;
      }
      if (statusTab === 'failed' && d.status !== 'failed' && !d.lastError) return false;
      if (q && !d.originalFilename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [documents, query, statusTab]);

  async function handleRetry(doc: DocumentDto) {
    setRetryingId(doc.id);
    try {
      await retryDocument(doc.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  }

  const tabs: Array<{ key: StatusTab; label: string; count: number }> = [
    { key: 'all', label: 'All files', count: counts.all },
    { key: 'ready', label: 'Ready', count: counts.ready },
    { key: 'processing', label: 'Processing', count: counts.processing },
    { key: 'failed', label: 'Failed', count: counts.failed }
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            All documents
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage your private PDFs, inspect version history, replace outdated files, or delete permanently.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void refreshDocuments()}>
          <RefreshCw
            className={`h-3.5 w-3.5 ${hasInFlight ? 'animate-spin text-blue-600' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      <UploadDropzone onUpload={uploadDocument} activeUpload={activeUpload} />

      {error && (
        <Alert tone="error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      {documents.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Ref-2 inspired status filter tabs */}
          <div
            role="tablist"
            aria-label="Filter documents by status"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1"
          >
            {tabs.map((tab) => {
              const active = statusTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setStatusTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      active
                        ? 'bg-blue-500 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by filename..."
              aria-label="Filter documents by filename"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
          <span>Loading documents...</span>
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={Files}
          title="No documents yet"
          description="Upload a PDF above to start extracting pages and building your knowledge base."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching documents"
          description={
            query
              ? `No files matched "${query}" in this view.`
              : 'No documents in this status category yet.'
          }
        />
      ) : (
        <DocumentTable
          documents={filtered}
          onViewDetails={setDetailsDoc}
          onReplace={setReplaceDoc}
          onRetry={handleRetry}
          onDelete={setDeleteDoc}
          retryingId={retryingId}
        />
      )}

      <DocumentDetailsModal document={detailsDoc} onClose={() => setDetailsDoc(null)} />
      <ReplaceDocumentModal
        document={replaceDoc}
        onClose={() => setReplaceDoc(null)}
        onReplace={replaceDocument}
      />
      <DeleteConfirmModal
        document={deleteDoc}
        onClose={() => setDeleteDoc(null)}
        onConfirm={deleteDocument}
      />
    </div>
  );
}
