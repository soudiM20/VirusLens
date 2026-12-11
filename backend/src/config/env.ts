import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from backend/ or monorepo root if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  QDRANT_URL: z.string().url().default('http://localhost:6333'),
  QDRANT_API_KEY: z.string().optional().default(''),
  QDRANT_COLLECTION: z.string().default('virallens_chunks'),
  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  OPENAI_CHAT_MODEL: z.string().default('gpt-4o-mini'),
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(2048).default(50),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
  RAG_TOP_K: z.coerce.number().int().min(1).max(25).default(8),
  RAG_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.25),
  RAG_MAX_CONTEXT_CHARS: z.coerce.number().int().min(500).max(60000).default(12000),
  RAG_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(100).max(4000).default(900),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(25),
  MAX_OCR_PAGES: z.coerce.number().int().positive().default(30),
  OCR_MIN_PAGE_CHARS: z.coerce.number().int().min(0).default(30),
  UPLOAD_DIR: z.string().default('./uploads'),
  CHUNK_SIZE: z.coerce.number().int().min(100).max(8000).default(1200),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).max(2000).default(200),
  INGESTION_RECOVERY_MS: z.coerce.number().int().min(1000).default(60000)
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const isTest = process.env.NODE_ENV === 'test';
  const raw = {
    ...process.env,
    JWT_SECRET:
      process.env.JWT_SECRET ??
      (isTest ? 'test-only-jwt-secret-key-minimum-32-chars' : undefined),
    MONGODB_URI:
      process.env.MONGODB_URI ??
      (isTest ? 'mongodb://127.0.0.1:27017/virallens_test' : undefined)
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}

export const env = loadEnv();
