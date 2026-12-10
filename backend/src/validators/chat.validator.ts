import mongoose from 'mongoose';
import { z } from 'zod';

const objectIdSchema = z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
  message: 'Invalid ObjectId format'
});

export const chatIdParamSchema = z.object({
  chatId: objectIdSchema
});

export const createChatSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  documentIds: z.array(objectIdSchema).max(50).optional()
});

export const sendMessageSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Question cannot be empty')
    .max(4000, 'Question exceeds maximum length of 4000 characters'),
  documentIds: z.array(objectIdSchema).max(50).optional()
});

export type CreateChatInput = z.infer<typeof createChatSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
