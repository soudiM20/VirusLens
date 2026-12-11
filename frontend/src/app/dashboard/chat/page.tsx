'use client';

import {
  FileText,
  Loader2,
  MessageSquareText,
  PanelLeft,
  Send,
  Upload,
  X
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent
} from 'react';
import { ChatSidebar } from '@/components/chat/ChatSidebar';
import {
  CitationDrawer,
  CitationSourcePanel
} from '@/components/chat/CitationDrawer';
import { DocumentScopePicker } from '@/components/chat/DocumentScopePicker';
import { MessageList } from '@/components/chat/MessageList';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import type { VerifiedCitationDto } from '@/types/api';

function ChatWorkspaceInner() {
  const searchParams = useSearchParams();
  const initialDocParam = searchParams.get('doc');

  const { documentsState, chatsState } = useWorkspace();
  const { readyDocuments } = documentsState;
  const {
    chats,
    activeChat,
    messages,
    isLoadingList,
    isLoadingMessages,
    isSending,
    error,
    setError,
    selectChat,
    createNewChat,
    sendQuestion,
    deleteChat
  } = chatsState;

  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    initialDocParam ? [initialDocParam] : []
  );
  const [question, setQuestion] = useState('');
  const [activeCitation, setActiveCitation] = useState<VerifiedCitationDto | null>(null);
  const [mobileChatsOpen, setMobileChatsOpen] = useState(false);
  const [isXlDesktop, setIsXlDesktop] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const update = () => setIsXlDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  useEffect(() => {
    if (!mobileChatsOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMobileChatsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileChatsOpen]);

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!question.trim() || isSending) return;
    const text = question;
    setQuestion('');
    try {
      await sendQuestion(text, selectedDocIds);
    } catch {
      setQuestion(text);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* Desktop Chat History Sidebar */}
      <div className="hidden w-64 shrink-0 md:block lg:w-72">
        <ChatSidebar
          chats={chats}
          activeChatId={activeChat?.id ?? null}
          isLoading={isLoadingList}
          onSelect={(id) => {
            setActiveCitation(null);
            void selectChat(id);
          }}
          onNewChat={() => {
            setActiveCitation(null);
            void createNewChat(selectedDocIds);
          }}
          onDelete={(id) => void deleteChat(id)}
        />
      </div>

      {/* Mobile Chat History Drawer */}
      {mobileChatsOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileChatsOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-72 flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                Conversations
              </span>
              <button
                type="button"
                onClick={() => setMobileChatsOpen(false)}
                aria-label="Close conversations list"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <ChatSidebar
                chats={chats}
                activeChatId={activeChat?.id ?? null}
                isLoading={isLoadingList}
                onSelect={(id) => {
                  setMobileChatsOpen(false);
                  setActiveCitation(null);
                  void selectChat(id);
                }}
                onNewChat={() => {
                  setMobileChatsOpen(false);
                  setActiveCitation(null);
                  void createNewChat(selectedDocIds);
                }}
                onDelete={(id) => void deleteChat(id)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Ref-3 inspired docked side-by-side Citation Viewer on xl+ screens */}
      {isXlDesktop && activeCitation && (
        <aside
          aria-label="Docked citation viewer"
          className="h-full w-[44%] shrink-0 border-r border-slate-200"
        >
          <CitationSourcePanel
            citation={activeCitation}
            onClose={() => setActiveCitation(null)}
            titleId="docked-citation-title"
          />
        </aside>
      )}

      {/* Main Chat Pane */}
      <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileChatsOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 md:hidden"
              aria-label="Open conversations list"
            >
              <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chats</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold text-slate-900">
                  {activeChat ? activeChat.title : 'Ask your documents'}
                </h1>
                {activeCitation && (
                  <span className="hidden items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 xl:inline-flex">
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    Inspecting {activeCitation.citationId}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500">
                Answers come strictly from active document versions with verified citations.
              </p>
            </div>
          </div>

          <DocumentScopePicker
            readyDocuments={readyDocuments}
            selectedDocIds={selectedDocIds}
            onChange={setSelectedDocIds}
          />
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-4">
            {error && (
              <Alert tone="error" onDismiss={() => setError(null)}>
                {error}
              </Alert>
            )}

            {readyDocuments.length === 0 && (
              <Alert tone="warning">
                You don&apos;t have any ready documents yet.{' '}
                <Link
                  href="/dashboard/documents"
                  className="font-semibold underline underline-offset-2"
                >
                  Upload a PDF
                </Link>{' '}
                and wait for processing to finish before asking questions.
              </Alert>
            )}

            {isLoadingMessages ? (
              <div className="flex items-center justify-center py-12 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
                <span>Loading conversation...</span>
              </div>
            ) : messages.length === 0 ? (
              <EmptyState
                icon={MessageSquareText}
                title="Ask a question about your documents"
                description="ViralLens retrieves relevant passages across your selected PDFs, defends against embedded prompt injections, and attaches verifiable page citations."
                action={
                  readyDocuments.length === 0 ? (
                    <Link
                      href="/dashboard/documents"
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>Upload PDF</span>
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <MessageList
                messages={messages}
                isSending={isSending}
                activeCitationPointId={activeCitation?.pointId ?? null}
                onSelectCitation={setActiveCitation}
              />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Ref-3 inspired elevated rounded composer bar */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2 shadow-2xs focus-within:border-blue-500 focus-within:bg-white"
          >
            <label htmlFor="chat-question" className="sr-only">
              Ask a question about your documents
            </label>
            <textarea
              id="chat-question"
              rows={1}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask any question about your uploaded documents..."
              maxLength={4000}
              className="min-h-[2.5rem] max-h-36 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <Button
              type="submit"
              size="md"
              isLoading={isSending}
              disabled={!question.trim()}
              aria-label="Send question"
              className="rounded-xl"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </Button>
          </form>
        </div>
      </div>

      {/* Modal slide-over drawer only when not in xl+ docked split-pane mode */}
      {!isXlDesktop && (
        <CitationDrawer
          citation={activeCitation}
          onClose={() => setActiveCitation(null)}
        />
      )}
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading chat workspace...</div>}>
      <ChatWorkspaceInner />
    </Suspense>
  );
}
