import { FileText } from 'lucide-react';
import type { VerifiedCitationDto } from '@/types/api';

export function CitationChips({
  citations,
  activeCitationPointId,
  onSelectCitation
}: {
  citations: VerifiedCitationDto[];
  activeCitationPointId?: string | null;
  onSelectCitation: (citation: VerifiedCitationDto) => void;
}) {
  if (!citations || citations.length === 0) return null;

  return (
    <div className="mt-3 border-t border-slate-200/80 pt-3">
      <p className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
        Verified sources ({citations.length})
      </p>
      <div className="flex flex-wrap gap-1.5">
        {citations.map((cite) => {
          const isSelected = activeCitationPointId === cite.pointId;
          return (
            <button
              key={`${cite.citationId}-${cite.pointId}`}
              type="button"
              onClick={() => onSelectCitation(cite)}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium shadow-2xs transition-colors ${
                isSelected
                  ? 'border-blue-500 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/40'
              }`}
            >
              <span className="rounded bg-blue-100/80 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-blue-700">
                {cite.citationId}
              </span>
              <FileText className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="max-w-[12rem] truncate">{cite.documentName}</span>
              <span className="text-slate-400">·</span>
              <span className="shrink-0 text-slate-600">p. {cite.pageNumber}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
