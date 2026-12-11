import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { isDatabaseConnected } from './config/db.js';
import { env } from './config/env.js';
import { checkQdrantHealth } from './config/qdrant.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { apiRateLimiter } from './middleware/rateLimit.middleware.js';
import authRoutes from './routes/auth.routes.js';
import chatRoutes from './routes/chat.routes.js';
import documentRoutes from './routes/document.routes.js';

export function createApp() {
  const app = express();

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', apiRateLimiter);

  app.get('/api/health', async (_req, res) => {
    const qdrant = env.NODE_ENV === 'test' ? 'skipped' : await checkQdrantHealth();
    res.status(200).json({
      status: 'ok',
      service: 'virallens-backend',
      database: isDatabaseConnected() ? 'connected' : 'disconnected',
      qdrant,
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/chats', chatRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
