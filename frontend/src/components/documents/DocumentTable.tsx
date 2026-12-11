'use client';

import {
  Eye,
  FileText,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Trash2
} from 'lucide-react';
import Link from 'next/link';
import { DocumentStatusBadge } from '@/components/documents/DocumentStatusBadge';
import { formatBytes, formatDate } from '@/lib/formatters';
import type { DocumentDto } from '@/types/api';

export function DocumentTable({
  documents,
  onViewDetails,
  onReplace,
  onRetry,
  onDelete,
  retryingId
}: {
  documents: DocumentDto[];
  onViewDetails: (doc: DocumentDto) => void;
  onReplace: (doc: DocumentDto) => void;
  onRetry: (doc: DocumentDto) => void;
  onDelete: (doc: DocumentDto) => void;
  retryingId?: string | null;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Uploaded documents"
      className="vl-table-wrap rounded-xl border border-slate-200 bg-white shadow-2xs"
    >
      <table className="vl-responsive-table w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 uppercase">
            <th className="px-4 py-3">Document</th>
            <th className="px-4 py-3">Size</th>
            <th className="px-4 py-3">Uploaded</th>
            <th className="px-4 py-3">Version</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {documents.map((doc) => {
            const isFailed = doc.status === 'failed' || Boolean(doc.lastError);
            const isBusy =
              doc.status === 'pending' ||
              doc.status === 'processing' ||
              doc.status === 'deleting';

            return (
              <tr key={doc.id} className="hover:bg-slate-50/60">
                <th scope="row" className="px-4 py-3.5 font-normal">
                  <div className="flex items-start gap-2.5">
                    <FileText
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onViewDetails(doc)}
                        className="truncate text-left font-medium text-slate-900 hover:underline"
                      >
                        {doc.originalFilename}
                      </button>
                      {doc.lastError && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-rose-600">
                          {doc.lastError}
                        </p>
                      )}
                    </div>
                  </div>
                </th>
                <td data-label="Size" className="px-4 py-3.5 text-xs text-slate-600">
                  {formatBytes(doc.fileSize)}
                </td>
                <td data-label="Uploaded" className="px-4 py-3.5 text-xs text-slate-600">
                  {formatDate(doc.createdAt)}
                </td>
                <td data-label="Version" className="px-4 py-3.5 text-xs text-slate-700">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">
                    {doc.activeVersion
                      ? `v${doc.activeVersion} active`
                      : `v${doc.latestVersion}`}
                  </span>
                </td>
                <td data-label="Status" className="px-4 py-3.5">
                  <DocumentStatusBadge doc={doc} />
                </td>
                <td data-label="Actions" className="px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => onViewDetails(doc)}
                      title="View details & version history"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Details</span>
                    </button>

                    {doc.status === 'ready' && (
                      <Link
                        href={`/dashboard/chat?doc=${encodeURIComponent(doc.id)}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ask</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => onReplace(doc)}
                      disabled={isBusy}
                      title="Upload a replacement version"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Replace</span>
                    </button>

                    {isFailed && (
                      <button
                        type="button"
                        onClick={() => onRetry(doc)}
                        disabled={retryingId === doc.id}
                        title="Retry processing"
                        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{retryingId === doc.id ? 'Retrying...' : 'Retry'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDelete(doc)}
                      disabled={doc.status === 'deleting'}
                      title="Delete document permanently"
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
