'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError } from '@/lib/apiClient';
import { chatService } from '@/services/chat.service';
import type { ChatDto, ChatMessageDto } from '@/types/api';

export function useChats(enabled = true) {
  const [chats, setChats] = useState<ChatDto[]>([]);
  const [activeChat, setActiveChat] = useState<ChatDto | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(enabled);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const selectChat = useCallback(async (chatId: string) => {
    setIsLoadingMessages(true);
    setError(null);
    try {
      const res = await chatService.get(chatId);
      if (!mountedRef.current) return;
      setActiveChat(res.chat);
      setMessages(res.messages);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof ApiClientError ? err.message : 'Failed to load chat history');
    } finally {
      if (mountedRef.current) {
        setIsLoadingMessages(false);
      }
    }
  }, []);

  const fetchChats = useCallback(
    async (selectFirstIfEmpty = false) => {
      setIsLoadingList(true);
      try {
        const res = await chatService.list();
        if (!mountedRef.current) return;
        setChats(res.chats);
        setError(null);
        if (selectFirstIfEmpty && res.chats.length > 0) {
          await selectChat(res.chats[0].id);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to load conversations');
      } finally {
        if (mountedRef.current) {
          setIsLoadingList(false);
        }
      }
    },
    [selectChat]
  );

  useEffect(() => {
    if (!enabled) {
      setIsLoadingList(false);
      return;
    }
    void fetchChats(true);
  }, [enabled, fetchChats]);

  const createNewChat = useCallback(async (documentIds?: string[]): Promise<ChatDto> => {
    setError(null);
    const res = await chatService.create(
      documentIds && documentIds.length > 0 ? { documentIds } : {}
    );
    if (mountedRef.current) {
      setChats((prev) => [res.chat, ...prev]);
      setActiveChat(res.chat);
      setMessages([]);
    }
    return res.chat;
  }, []);

  const sendQuestion = useCallback(
    async (question: string, documentIds?: string[]): Promise<void> => {
      const trimmed = question.trim();
      if (!trimmed) return;

      setIsSending(true);
      setError(null);

      try {
        let targetChatId = activeChat?.id;
        if (!targetChatId) {
          const created = await chatService.create(
            documentIds && documentIds.length > 0 ? { documentIds } : {}
          );
          targetChatId = created.chat.id;
          if (mountedRef.current) {
            setChats((prev) => [created.chat, ...prev]);
            setActiveChat(created.chat);
          }
        }

        const res = await chatService.sendMessage(targetChatId, {
          question: trimmed,
          ...(documentIds && documentIds.length > 0 ? { documentIds } : {})
        });

        if (!mountedRef.current) return;
        setActiveChat(res.chat);
        setChats((prev) => [
          res.chat,
          ...prev.filter((c) => c.id !== res.chat.id)
        ]);
        setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to send question. Please try again.';
        setError(msg);
        throw err;
      } finally {
        if (mountedRef.current) {
          setIsSending(false);
        }
      }
    },
    [activeChat]
  );

  const deleteChat = useCallback(
    async (chatId: string) => {
      setError(null);
      await chatService.delete(chatId);
      if (!mountedRef.current) return;

      const remaining = chats.filter((c) => c.id !== chatId);
      setChats(remaining);
      if (activeChat?.id === chatId) {
        if (remaining.length > 0) {
          await selectChat(remaining[0].id);
        } else {
          setActiveChat(null);
          setMessages([]);
        }
      }
    },
    [chats, activeChat, selectChat]
  );

  return {
    chats,
    activeChat,
    messages,
    isLoadingList,
    isLoadingMessages,
    isSending,
    error,
    setError,
    refreshChats: () => fetchChats(false),
    selectChat,
    createNewChat,
    sendQuestion,
    deleteChat
  };
}
