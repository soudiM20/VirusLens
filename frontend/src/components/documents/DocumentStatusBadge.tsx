import { Loader2 } from 'lucide-react';
import { getDocumentStagePresentation } from '@/lib/formatters';
import type { DocumentDto } from '@/types/api';

const TONE_CLASSES = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  danger: 'bg-rose-50 text-rose-700 border-rose-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200'
};

const DOT_CLASSES = {
  neutral: 'bg-slate-400',
  info: 'bg-blue-600',
  success: 'bg-emerald-600',
  danger: 'bg-rose-600',
  warning: 'bg-amber-600'
};

export function DocumentStatusBadge({ doc }: { doc: DocumentDto }) {
  const state = getDocumentStagePresentation(doc);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE_CLASSES[state.tone]}`}
    >
      {state.isSpinning ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : (
        <span
          className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[state.tone]}`}
          aria-hidden="true"
        />
      )}
      <span>{state.label}</span>
    </span>
  );
}
