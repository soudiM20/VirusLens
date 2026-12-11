'use client';

import { ExternalLink, Eye, EyeOff, FileText, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { documentService } from '@/services/document.service';
import type { VerifiedCitationDto } from '@/types/api';

export function CitationSourcePanel({
  citation,
  onClose,
  titleId = 'citation-viewer-title'
}: {
  citation: VerifiedCitationDto;
  onClose: () => void;
  titleId?: string;
}) {
  const [showPdfPreview, setShowPdfPreview] = useState(false);

  useEffect(() => {
    setShowPdfPreview(false);
  }, [citation.pointId, citation.pageNumber]);

  const pdfUrl = documentService.getFileUrl(
    citation.documentId,
    citation.documentVersion,
    citation.pageNumber
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Verified source {citation.citationId}</span>
          </div>
          <h2 id={titleId} className="mt-2 truncate text-sm font-semibold text-slate-900">
            {citation.documentName}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Version v{citation.documentVersion} · Page {citation.pageNumber} · Relevance{' '}
            {(citation.score * 100).toFixed(0)}%
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close citation viewer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Retrieved source excerpt
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              chunk #{citation.chunkIndex}
            </span>
          </div>
          <blockquote className="rounded-xl border border-blue-200/80 bg-sky-50/50 p-4 text-xs leading-relaxed whitespace-pre-wrap text-slate-800 sm:text-sm">
            {citation.excerpt}
          </blockquote>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                Source document page (Page {citation.pageNumber})
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Open the authenticated PDF directly at page {citation.pageNumber} or toggle inline preview.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPdfPreview((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {showPdfPreview ? (
                  <EyeOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                )}
                <span>{showPdfPreview ? 'Hide inline PDF' : 'Preview PDF page'}</span>
              </button>
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Page {citation.pageNumber}</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>

          {showPdfPreview && (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <iframe
                key={pdfUrl}
                src={pdfUrl}
                title={`${citation.documentName} page ${citation.pageNumber}`}
                className="h-[420px] w-full bg-white"
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 justify-end border-t border-slate-200 px-5 py-3">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

export function CitationDrawer({
  citation,
  onClose
}: {
  citation: VerifiedCitationDto | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (citation) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [citation]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="citation-drawer-title"
      className="my-0 mr-0 ml-auto h-screen max-h-screen w-[min(100vw,36rem)] border-l border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      {citation && (
        <CitationSourcePanel
          citation={citation}
          onClose={onClose}
          titleId="citation-drawer-title"
        />
      )}
    </dialog>
  );
}
