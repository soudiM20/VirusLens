import { Router } from 'express';
import {
  createChatHandler,
  deleteChatHandler,
  getChatHandler,
  listChatsHandler,
  sendMessageHandler
} from '../controllers/chat.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { chatRateLimiter } from '../middleware/rateLimit.middleware.js';

const router = Router();

router.use(authMiddleware);

router.post('/', createChatHandler);
router.get('/', listChatsHandler);
router.get('/:chatId', getChatHandler);
router.post('/:chatId/messages', chatRateLimiter, sendMessageHandler);
router.delete('/:chatId', deleteChatHandler);

export default router;
