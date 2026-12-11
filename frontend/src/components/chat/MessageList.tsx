import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { CitationChips } from '@/components/chat/CitationChips';
import { formatDateTime } from '@/lib/formatters';
import type { ChatMessageDto, VerifiedCitationDto } from '@/types/api';

export function MessageList({
  messages,
  isSending,
  activeCitationPointId,
  onSelectCitation
}: {
  messages: ChatMessageDto[];
  isSending: boolean;
  activeCitationPointId?: string | null;
  onSelectCitation: (citation: VerifiedCitationDto) => void;
}) {
  return (
    <div className="space-y-4">
      {messages.map((msg) => {
        if (msg.role === 'user') {
          return (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-2xl rounded-2xl rounded-br-sm bg-blue-600 px-4 py-3 text-sm text-white shadow-xs">
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                <p className="mt-1.5 text-right text-[11px] text-blue-100">
                  {formatDateTime(msg.createdAt)}
                </p>
              </div>
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex justify-start">
            <div className="w-full max-w-3xl rounded-2xl rounded-bl-sm border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                {msg.grounded ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Evidence-backed answer
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Insufficient document evidence
                  </span>
                )}
                <span className="text-[11px] text-slate-400">
                  {formatDateTime(msg.createdAt)}
                </span>
              </div>

              <div className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800">
                {msg.content}
              </div>

              <CitationChips
                citations={msg.citations}
                activeCitationPointId={activeCitationPointId}
                onSelectCitation={onSelectCitation}
              />
            </div>
          </div>
        );
      })}

      {isSending && (
        <div className="flex justify-start">
          <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-2xs">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
            <span>Retrieving document chunks and verifying citations...</span>
          </div>
        </div>
      )}
    </div>
  );
}
