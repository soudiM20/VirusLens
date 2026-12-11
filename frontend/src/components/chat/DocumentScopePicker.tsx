'use client';

import { Check, ChevronDown, Files } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DocumentDto } from '@/types/api';

export function DocumentScopePicker({
  readyDocuments,
  selectedDocIds,
  onChange
}: {
  readyDocuments: DocumentDto[];
  selectedDocIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function toggleDoc(id: string) {
    if (selectedDocIds.includes(id)) {
      onChange(selectedDocIds.filter((item) => item !== id));
    } else {
      onChange([...selectedDocIds, id]);
    }
  }

  const label =
    readyDocuments.length === 0
      ? 'No ready PDFs'
      : selectedDocIds.length === 0
        ? `All ready PDFs (${readyDocuments.length})`
        : `${selectedDocIds.length} PDF${selectedDocIds.length > 1 ? 's' : ''} selected`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={readyDocuments.length === 0}
        aria-expanded={open}
        className="inline-flex h-8 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Files className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      </button>

      {open && readyDocuments.length > 0 && (
        <div className="absolute right-0 z-30 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
          <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 px-2 pb-1.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Document scope
            </span>
            {selectedDocIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] font-medium text-blue-600 underline underline-offset-2"
              >
                Use all ready
              </button>
            )}
          </div>

          <ul className="max-h-60 space-y-0.5 overflow-y-auto">
            {readyDocuments.map((doc) => {
              const checked = selectedDocIds.includes(doc.id);
              return (
                <li key={doc.id}>
                  <button
                    type="button"
                    onClick={() => toggleDoc(doc.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <span className="truncate font-medium">{doc.originalFilename}</span>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
