import { apiRequest } from '@/lib/apiClient';
import type { ChatDto, ChatMessageDto } from '@/types/api';

export const chatService = {
  list(): Promise<{ chats: ChatDto[] }> {
    return apiRequest<{ chats: ChatDto[] }>('/api/chats', { method: 'GET' });
  },

  create(input?: { title?: string; documentIds?: string[] }): Promise<{ chat: ChatDto }> {
    return apiRequest<{ chat: ChatDto }>('/api/chats', {
      method: 'POST',
      body: input ?? {}
    });
  },

  get(chatId: string): Promise<{ chat: ChatDto; messages: ChatMessageDto[] }> {
    return apiRequest<{ chat: ChatDto; messages: ChatMessageDto[] }>(
      `/api/chats/${encodeURIComponent(chatId)}`,
      { method: 'GET' }
    );
  },

  sendMessage(
    chatId: string,
    input: { question: string; documentIds?: string[] }
  ): Promise<{
    chat: ChatDto;
    userMessage: ChatMessageDto;
    assistantMessage: ChatMessageDto;
  }> {
    return apiRequest(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
      method: 'POST',
      body: input
    });
  },

  delete(chatId: string): Promise<{
    message: string;
    deletedChatId: string;
    deletedMessagesCount: number;
  }> {
    return apiRequest(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'DELETE'
    });
  }
};
