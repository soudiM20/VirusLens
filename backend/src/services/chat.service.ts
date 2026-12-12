import { Chat, type IChat } from '../models/Chat.js';
import {
  ChatMessage,
  type IChatMessage,
  type IVerifiedCitation
} from '../models/ChatMessage.js';
import { DocumentModel } from '../models/Document.js';
import { ApiError } from '../utils/ApiError.js';
import type { CreateChatInput, SendMessageInput } from '../validators/chat.validator.js';
import { answerQuestionWithRag, type AskRagInput } from './rag.service.js';

export interface ChatDto {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatMessageDto {
  id: string;
  chatId: string;
  userId: string;
  role: IChatMessage['role'];
  content: string;
  scopedDocumentIds: string[];
  citations: IVerifiedCitation[];
  grounded: boolean;
  retrievalStats?: IChatMessage['retrievalStats'];
  createdAt: Date;
}

function toChatDto(chat: IChat): ChatDto {
  return {
    id: chat._id.toString(),
    userId: chat.userId.toString(),
    title: chat.title,
    documentIds: chat.documentIds.map((id) => id.toString()),
    lastMessageAt: chat.lastMessageAt,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt
  };
}

function toChatMessageDto(msg: IChatMessage): ChatMessageDto {
  return {
    id: msg._id.toString(),
    chatId: msg.chatId.toString(),
    userId: msg.userId.toString(),
    role: msg.role,
    content: msg.content,
    scopedDocumentIds: msg.scopedDocumentIds.map((id) => id.toString()),
    citations: msg.citations,
    grounded: msg.grounded,
    ...(msg.retrievalStats ? { retrievalStats: msg.retrievalStats } : {}),
    createdAt: msg.createdAt
  };
}

function deriveChatTitle(question: string): string {
  const cleaned = question.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 60) return cleaned;
  return cleaned.slice(0, 57).trimEnd() + '...';
}

export async function createChat(userId: string, input: CreateChatInput): Promise<ChatDto> {
  const uniqueDocIds = Array.from(new Set(input.documentIds ?? []));
  if (uniqueDocIds.length > 0) {
    const ownedCount = await DocumentModel.countDocuments({
      _id: { $in: uniqueDocIds },
      userId,
      status: { $ne: 'deleting' }
    });
    if (ownedCount !== uniqueDocIds.length) {
      throw new ApiError(
        404,
        'One or more selected documents were not found',
        'DOCUMENT_NOT_FOUND'
      );
    }
  }

  const chat = await Chat.create({
    userId,
    title: input.title ?? 'New Chat',
    documentIds: uniqueDocIds,
    lastMessageAt: new Date()
  });

  return toChatDto(chat);
}

export async function listUserChats(userId: string): Promise<ChatDto[]> {
  const chats = await Chat.find({ userId }).sort({ lastMessageAt: -1, updatedAt: -1 });
  return chats.map(toChatDto);
}

export async function getUserChatWithMessages(
  userId: string,
  chatId: string
): Promise<{ chat: ChatDto; messages: ChatMessageDto[] }> {
  const chat = await Chat.findOne({ _id: chatId, userId });
  if (!chat) {
    throw new ApiError(404, 'Chat not found', 'CHAT_NOT_FOUND');
  }

  const messages = await ChatMessage.find({ chatId: chat._id, userId }).sort({ createdAt: 1 });
  return {
    chat: toChatDto(chat),
    messages: messages.map(toChatMessageDto)
  };
}

export async function sendChatMessage(
  userId: string,
  chatId: string,
  input: SendMessageInput,
  ragDeps: Pick<AskRagInput, 'embeddingClient' | 'vectorSearchRunner' | 'chatClient'> = {}
): Promise<{
  chat: ChatDto;
  userMessage: ChatMessageDto;
  assistantMessage: ChatMessageDto;
}> {
  const chat = await Chat.findOne({ _id: chatId, userId });
  if (!chat) {
    throw new ApiError(404, 'Chat not found', 'CHAT_NOT_FOUND');
  }

  const fallbackDocumentIds = chat.documentIds.map((id) => id.toString());

  const ragResult = await answerQuestionWithRag({
    userId,
    question: input.question,
    explicitDocumentIds: input.documentIds,
    fallbackDocumentIds,
    ...ragDeps
  });

  const scopedIds =
    input.documentIds && input.documentIds.length > 0
      ? input.documentIds
      : ragResult.readyDocumentIds;

  const userMessage = await ChatMessage.create({
    chatId: chat._id,
    userId,
    role: 'user',
    content: input.question,
    scopedDocumentIds: scopedIds,
    citations: [],
    grounded: true
  });

  const assistantMessage = await ChatMessage.create({
    chatId: chat._id,
    userId,
    role: 'assistant',
    content: ragResult.answer,
    scopedDocumentIds: scopedIds,
    citations: ragResult.citations,
    grounded: ragResult.grounded,
    retrievalStats: {
      retrievedCount: ragResult.retrievedCount,
      verifiedCitationCount: ragResult.citations.length,
      model: ragResult.model
    }
  });

  if (chat.title === 'New Chat') {
    chat.title = deriveChatTitle(input.question);
  }
  chat.lastMessageAt = new Date();
  await chat.save();

  return {
    chat: toChatDto(chat),
    userMessage: toChatMessageDto(userMessage),
    assistantMessage: toChatMessageDto(assistantMessage)
  };
}

export async function deleteUserChat(
  userId: string,
  chatId: string
): Promise<{ deletedChatId: string; deletedMessagesCount: number }> {
  const chat = await Chat.findOne({ _id: chatId, userId });
  if (!chat) {
    throw new ApiError(404, 'Chat not found', 'CHAT_NOT_FOUND');
  }

  const msgDeleteResult = await ChatMessage.deleteMany({ chatId: chat._id, userId });
  await Chat.deleteOne({ _id: chat._id, userId });

  return {
    deletedChatId: chatId,
    deletedMessagesCount: msgDeleteResult.deletedCount ?? 0
  };
}
