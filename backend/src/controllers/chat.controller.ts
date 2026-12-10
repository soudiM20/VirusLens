import type { NextFunction, Request, Response } from 'express';
import {
  createChat,
  deleteUserChat,
  getUserChatWithMessages,
  listUserChats,
  sendChatMessage
} from '../services/chat.service.js';
import {
  chatIdParamSchema,
  createChatSchema,
  sendMessageSchema
} from '../validators/chat.validator.js';

export async function createChatHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const input = createChatSchema.parse(req.body ?? {});
    const chat = await createChat(userId, input);
    res.status(201).json({ chat });
  } catch (error) {
    next(error);
  }
}

export async function listChatsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const chats = await listUserChats(userId);
    res.status(200).json({ chats });
  } catch (error) {
    next(error);
  }
}

export async function getChatHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { chatId } = chatIdParamSchema.parse(req.params);
    const result = await getUserChatWithMessages(userId, chatId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function sendMessageHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { chatId } = chatIdParamSchema.parse(req.params);
    const input = sendMessageSchema.parse(req.body);
    const result = await sendChatMessage(userId, chatId, input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function deleteChatHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { chatId } = chatIdParamSchema.parse(req.params);
    const result = await deleteUserChat(userId, chatId);
    res.status(200).json({ message: 'Chat deleted successfully', ...result });
  } catch (error) {
    next(error);
  }
}
