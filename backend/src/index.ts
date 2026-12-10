import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

async function bootstrap(): Promise<void> {
  await connectDatabase(env.MONGODB_URI);

  const app = createApp();
  app.listen(env.PORT, () => {
    logger.info('ViralLens API server started', {
      port: env.PORT,
      env: env.NODE_ENV
    });
  });
}

bootstrap().catch((error) => {
  logger.error('Failed to start server', {
    error: error instanceof Error ? error.message : String(error)
  });
  process.exit(1);
});
