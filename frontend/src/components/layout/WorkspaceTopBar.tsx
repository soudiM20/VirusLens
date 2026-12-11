'use client';

import { FileText, MessageSquareText, Search, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';

function getInitials(name?: string | null): string {
  if (!name) return 'VL';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function WorkspaceTopBar() {
  const router = useRouter();
  const { user } = useAuth();
  const { documentsState, chatsState } = useWorkspace();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setFocused(true);
      }
      if (e.key === 'Escape') {
        setFocused(false);
        searchInputRef.current?.blur();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { docs: [], chats: [] };
    return {
      docs: documentsState.documents
        .filter((d) => d.originalFilename.toLowerCase().includes(q))
        .slice(0, 4),
      chats: chatsState.chats
        .filter((c) => c.title.toLowerCase().includes(q))
        .slice(0, 4)
    };
  }, [query, documentsState.documents, chatsState.chats]);

  const hasResults = results.docs.length > 0 || results.chats.length > 0;

  return (
    <div className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 backdrop-blur lg:flex">
      <div ref={containerRef} className="relative w-full max-w-md">
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setFocused(true);
          }}
          placeholder="Search documents or conversations..."
          aria-label="Search documents or conversations"
          className="h-9 w-full rounded-full border border-slate-200 bg-slate-50 pr-14 pl-10 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            ⌘K
          </kbd>
        )}

        {focused && query.trim().length > 0 && (
          <div className="absolute right-0 left-0 mt-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
            {!hasResults ? (
              <p className="px-3 py-4 text-center text-xs text-slate-500">
                No documents or conversations match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <div className="space-y-2">
                {results.docs.length > 0 && (
                  <div>
                    <p className="px-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      Documents
                    </p>
                    {results.docs.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setFocused(false);
                          setQuery('');
                          router.push('/dashboard/documents');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate font-medium">{doc.originalFilename}</span>
                      </button>
                    ))}
                  </div>
                )}

                {results.chats.length > 0 && (
                  <div>
                    <p className="px-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      Conversations
                    </p>
                    {results.chats.map((chat) => (
                      <button
                        key={chat.id}
                        type="button"
                        onClick={() => {
                          setFocused(false);
                          setQuery('');
                          void chatsState.selectChat(chat.id);
                          router.push('/dashboard/chat');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                      >
                        <MessageSquareText
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">{chat.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/documents"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Upload className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span>Upload PDF</span>
        </Link>
        <div
          title={user?.email}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white"
        >
          {getInitials(user?.name)}
        </div>
      </div>
    </div>
  );
}
