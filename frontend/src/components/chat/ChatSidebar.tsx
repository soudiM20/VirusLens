'use client';

import { Loader2, MessageSquarePlus, MessageSquareText, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/formatters';
import type { ChatDto } from '@/types/api';

function getDateGroup(iso: string): 'Today' | 'Yesterday' | 'Earlier' {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const ts = date.getTime();
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfYesterday) return 'Yesterday';
  return 'Earlier';
}

export function ChatSidebar({
  chats,
  activeChatId,
  isLoading,
  onSelect,
  onNewChat,
  onDelete
}: {
  chats: ChatDto[];
  activeChatId: string | null;
  isLoading: boolean;
  onSelect: (chatId: string) => void;
  onNewChat: () => void;
  onDelete: (chatId: string) => void;
}) {
  const [search, setSearch] = useState('');

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? chats.filter((c) => c.title.toLowerCase().includes(q))
      : chats;

    const groups: Record<'Today' | 'Yesterday' | 'Earlier', ChatDto[]> = {
      Today: [],
      Yesterday: [],
      Earlier: []
    };
    for (const chat of filtered) {
      groups[getDateGroup(chat.lastMessageAt)].push(chat);
    }
    return groups;
  }, [chats, search]);

  const groupKeys: Array<'Today' | 'Yesterday' | 'Earlier'> = [
    'Today',
    'Yesterday',
    'Earlier'
  ];

  return (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="space-y-2.5 border-b border-slate-200 p-3.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pr-2.5 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>
        <Button size="sm" variant="primary" onClick={onNewChat} className="w-full">
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New conversation</span>
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {isLoading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" aria-hidden="true" />
            <span>Loading chats...</span>
          </div>
        ) : chats.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-500">
            No conversations yet. Ask a question to start one.
          </div>
        ) : (
          <div className="space-y-4">
            {groupKeys.map((label) => {
              const items = grouped[label];
              if (items.length === 0) return null;
              return (
                <div key={label}>
                  <p className="mb-1.5 px-2 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                    {label}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((chat) => {
                      const active = chat.id === activeChatId;
                      return (
                        <li
                          key={chat.id}
                          className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                            active
                              ? 'bg-blue-50 text-blue-900'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelect(chat.id)}
                            className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          >
                            <MessageSquareText
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                active ? 'text-blue-600' : 'text-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium">{chat.title}</p>
                              <p
                                className={`mt-0.5 truncate text-[11px] ${
                                  active ? 'text-blue-600/80' : 'text-slate-400'
                                }`}
                              >
                                {formatDateTime(chat.lastMessageAt)}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => onDelete(chat.id)}
                            aria-label={`Delete conversation ${chat.title}`}
                            title="Delete conversation"
                            className={`rounded p-1 opacity-70 transition-opacity hover:opacity-100 ${
                              active
                                ? 'text-blue-600 hover:bg-blue-100'
                                : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
