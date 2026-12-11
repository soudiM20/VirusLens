import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

function resolveApiUrlFromRootEnv(): string | undefined {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  const rootEnvPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(rootEnvPath)) {
    return undefined;
  }
  const lines = fs.readFileSync(rootEnvPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('NEXT_PUBLIC_API_URL=')) {
      return trimmed.slice('NEXT_PUBLIC_API_URL='.length).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return undefined;
}

const resolvedApiUrl = resolveApiUrlFromRootEnv();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.resolve(__dirname, '..'),
  ...(resolvedApiUrl
    ? {
        env: {
          NEXT_PUBLIC_API_URL: resolvedApiUrl
        }
      }
    : {})
};

export default nextConfig;
