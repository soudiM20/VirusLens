import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { ensureVectorIndex } from './config/vectorIndex.js';
import { processPendingDeletionJobs } from './services/deletion.service.js';
import { recoverInterruptedIngestions } from './services/ingestion.service.js';
import { logger } from './utils/logger.js';

async function bootstrap(): Promise<void> {
  await connectDatabase(env.MONGODB_URI);

  const vectorIndexStatus = await ensureVectorIndex();
  if (vectorIndexStatus === 'ready') {
    logger.info('MongoDB Atlas Vector Search index is ready');
  } else {
    logger.warn('MongoDB Atlas Vector Search index status at startup', { vectorIndexStatus });
  }

  // Recover any interrupted ingestions or pending deletions from a previous run
  await recoverInterruptedIngestions().catch((err) =>
    logger.warn('Startup ingestion recovery warning', {
      error: err instanceof Error ? err.message : String(err)
    })
  );
  await processPendingDeletionJobs().catch((err) =>
    logger.warn('Startup deletion retry warning', {
      error: err instanceof Error ? err.message : String(err)
    })
  );

  // Periodic background sweep for partial deletion retries and stale stuck jobs
  const recoveryTimer = setInterval(() => {
    void processPendingDeletionJobs().catch(() => undefined);
    void recoverInterruptedIngestions({}, { staleOnlyMs: env.INGESTION_RECOVERY_MS }).catch(
      () => undefined
    );
  }, env.INGESTION_RECOVERY_MS);
  recoveryTimer.unref();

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
