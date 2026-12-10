const REDACT_KEYS = new Set(['password', 'passwordHash', 'token', 'jwt', 'authorization', 'apiKey']);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    clean[key] = REDACT_KEYS.has(key) ? '[REDACTED]' : value;
  }
  return clean;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message, ...sanitizeMeta(meta) }));
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    console.warn(JSON.stringify({ level: 'warn', time: new Date().toISOString(), message, ...sanitizeMeta(meta) }));
  },
  error(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    console.error(JSON.stringify({ level: 'error', time: new Date().toISOString(), message, ...sanitizeMeta(meta) }));
  }
};
