'use client';

import { ArrowRight, CheckCircle2, Clock, Files, Loader2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentDetailsModal } from '@/components/documents/DocumentDetailsModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { ReplaceDocumentModal } from '@/components/documents/ReplaceDocumentModal';
import { UploadDropzone } from '@/components/documents/UploadDropzone';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { ApiClientError } from '@/lib/apiClient';
import type { DocumentDto } from '@/types/api';

export default function DashboardOverviewPage() {
  const { user } = useAuth();
  const { documentsState } = useWorkspace();
  const {
    documents,
    readyDocuments,
    isLoading,
    hasInFlight,
    error,
    setError,
    activeUpload,
    uploadDocument,
    replaceDocument,
    retryDocument,
    deleteDocument
  } = documentsState;

  const [detailsDoc, setDetailsDoc] = useState<DocumentDto | null>(null);
  const [replaceDoc, setReplaceDoc] = useState<DocumentDto | null>(null);
  const [deleteDoc, setDeleteDoc] = useState<DocumentDto | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const processingCount = documents.filter(
    (d) => d.status === 'pending' || d.status === 'processing'
  ).length;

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

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
      {/* Ref-2 inspired subtle welcome banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-200/70 bg-gradient-to-r from-blue-50 via-sky-50/80 to-indigo-50/60 px-6 py-5">
        <div className="flex items-start gap-3.5">
          <span className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-2xs ring-1 ring-blue-100 sm:flex">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Welcome back, {user?.name?.split(' ')[0] || 'there'}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload private PDFs, track extraction &amp; vector indexing, and query documents with exact page citations.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/chat"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white shadow-xs hover:bg-blue-700"
        >
          <span>Open AI Chat</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {/* Metrics */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total documents</span>
            <Files className="h-4 w-4 text-blue-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{documents.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Ready for chat</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{readyDocuments.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Processing queue</span>
            <Clock className="h-4 w-4 text-amber-500" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{processingCount}</p>
        </div>
      </div>

      <UploadDropzone
        onUpload={uploadDocument}
        activeUpload={activeUpload}
        showPipelineCards
      />

      {error && (
        <Alert tone="error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">Recent documents</h2>
            {hasInFlight && (
              <span className="inline-flex items-center gap-1 text-xs text-blue-600">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                Live status active
              </span>
            )}
          </div>
          {documents.length > 0 && (
            <Link
              href="/dashboard/documents"
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              View all ({documents.length})
            </Link>
          )}
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
            <span>Loading your documents...</span>
          </div>
        ) : documents.length === 0 ? (
          <EmptyState
            icon={Files}
            title="No documents uploaded yet"
            description="Drop a PDF above to extract its pages, index tables, and start asking grounded questions."
          />
        ) : (
          <DocumentTable
            documents={documents.slice(0, 6)}
            onViewDetails={setDetailsDoc}
            onReplace={setReplaceDoc}
            onRetry={handleRetry}
            onDelete={setDeleteDoc}
            retryingId={retryingId}
          />
        )}
      </section>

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
