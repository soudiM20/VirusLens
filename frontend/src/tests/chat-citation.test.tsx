import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from '@/components/chat/ChatSidebar';
import { CitationDrawer } from '@/components/chat/CitationDrawer';
import { DocumentScopePicker } from '@/components/chat/DocumentScopePicker';
import { MessageList } from '@/components/chat/MessageList';
import type { ChatDto, ChatMessageDto, DocumentDto, VerifiedCitationDto } from '@/types/api';

const READY_DOCS: DocumentDto[] = [
  {
    id: 'doc-1',
    userId: 'u1',
    originalFilename: 'SLA.pdf',
    mimeType: 'application/pdf',
    fileSize: 10000,
    activeVersion: 2,
    latestVersion: 2,
    status: 'ready',
    processingStage: null,
    lastError: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z'
  },
  {
    id: 'doc-2',
    userId: 'u1',
    originalFilename: 'Pricing.pdf',
    mimeType: 'application/pdf',
    fileSize: 10000,
    activeVersion: 1,
    latestVersion: 1,
    status: 'ready',
    processingStage: null,
    lastError: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z'
  }
];

const MESSAGES: ChatMessageDto[] = [
  {
    id: 'm1',
    chatId: 'c1',
    userId: 'u1',
    role: 'user',
    content: 'What is the SLA uptime guarantee?',
    scopedDocumentIds: ['doc-1'],
    citations: [],
    grounded: true,
    createdAt: '2026-12-10T10:01:00.000Z'
  },
  {
    id: 'm2',
    chatId: 'c1',
    userId: 'u1',
    role: 'assistant',
    content: 'The SLA guarantees 99.9% monthly uptime [C1].',
    scopedDocumentIds: ['doc-1'],
    citations: [
      {
        citationId: 'C1',
        documentId: 'doc-1',
        documentName: 'SLA.pdf',
        documentVersion: 2,
        pageNumber: 7,
        chunkIndex: 3,
        pointId: 'pt-7',
        excerpt: 'ViralLens commits to 99.9% monthly uptime for Enterprise customers.',
        score: 0.91
      }
    ],
    grounded: true,
    createdAt: '2026-12-10T10:01:02.000Z'
  },
  {
    id: 'm3',
    chatId: 'c1',
    userId: 'u1',
    role: 'assistant',
    content: 'Your uploaded documents do not specify hardware warranty terms.',
    scopedDocumentIds: ['doc-1'],
    citations: [],
    grounded: false,
    createdAt: '2026-12-10T10:02:02.000Z'
  }
];

describe('Chat Workspace & Citation Viewer', () => {
  it('allows multi-document selection in DocumentScopePicker', () => {
    const onChange = vi.fn();
    render(
      <DocumentScopePicker
        readyDocuments={READY_DOCS}
        selectedDocIds={[]}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /All ready PDFs \(2\)/i }));
    fireEvent.click(screen.getByText('SLA.pdf'));
    expect(onChange).toHaveBeenCalledWith(['doc-1']);
  });

  it('distinguishes grounded vs ungrounded messages and opens CitationDrawer on click', () => {
    function Harness() {
      const [selected, setSelected] = useState<VerifiedCitationDto | null>(null);
      return (
        <>
          <MessageList
            messages={MESSAGES}
            isSending={false}
            onSelectCitation={setSelected}
          />
          <CitationDrawer citation={selected} onClose={() => setSelected(null)} />
        </>
      );
    }

    render(<Harness />);

    expect(screen.getByText('Evidence-backed answer')).toBeInTheDocument();
    expect(screen.getByText('Insufficient document evidence')).toBeInTheDocument();

    const chip = screen.getByRole('button', { name: /C1.*SLA\.pdf.*p\. 7/i });
    fireEvent.click(chip);

    expect(
      screen.getByText('ViralLens commits to 99.9% monthly uptime for Enterprise customers.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Version v2 · Page 7/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Open Page 7/i });
    expect(link).toHaveAttribute(
      'href',
      expect.stringContaining('/api/documents/doc-1/file?version=2#page=7')
    );
  });

  it('groups conversations by date and filters by search in ChatSidebar', () => {
    const now = new Date().toISOString();
    const older = '2026-01-10T10:00:00.000Z';
    const sampleChats: ChatDto[] = [
      {
        id: 'c1',
        userId: 'u1',
        title: 'Vendor SLA Review',
        documentIds: [],
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'c2',
        userId: 'u1',
        title: 'Q1 Pricing Audit',
        documentIds: [],
        lastMessageAt: older,
        createdAt: older,
        updatedAt: older
      }
    ];

    render(
      <ChatSidebar
        chats={sampleChats}
        activeChatId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Earlier')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Search conversations/i), {
      target: { value: 'Pricing' }
    });
    expect(screen.queryByText('Vendor SLA Review')).not.toBeInTheDocument();
    expect(screen.getByText('Q1 Pricing Audit')).toBeInTheDocument();
  });
});
