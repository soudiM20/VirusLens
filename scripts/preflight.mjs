import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const mode = process.argv[2] || 'dev';

function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    vars[key] = val;
  }
  return vars;
}

const rootEnvPath = path.join(rootDir, '.env');
const backendEnvPath = path.join(rootDir, 'backend', '.env');
const hasEnvFile = fs.existsSync(rootEnvPath) || fs.existsSync(backendEnvPath);

const combinedEnv = {
  ...parseEnvFile(rootEnvPath),
  ...parseEnvFile(backendEnvPath),
  ...process.env
};

if (!hasEnvFile && !combinedEnv.MONGODB_URI) {
  console.error('\n[ViralLens] Missing .env configuration.');
  console.error('  1. Copy .env.example to .env at the repository root.');
  console.error('  2. Fill in MONGODB_URI, JWT_SECRET, QDRANT_URL, and OPENAI_API_KEY.');
  console.error('  3. Re-run `npm run dev` (or `npm run build && npm run start`).\n');
  process.exit(1);
}

const missingOrPlaceholder = [];
const checks = [
  ['JWT_SECRET', 'replace-with-'],
  ['MONGODB_URI', '<username>'],
  ['QDRANT_URL', ''],
  ['OPENAI_API_KEY', 'sk-replace-with-']
];

for (const [key, placeholder] of checks) {
  const value = (combinedEnv[key] || '').trim();
  if (!value || (placeholder && value.includes(placeholder))) {
    missingOrPlaceholder.push(key);
  }
}

if (missingOrPlaceholder.length > 0) {
  console.error('\n[ViralLens] Incomplete environment configuration in .env:');
  console.error(`  Please set valid values for: ${missingOrPlaceholder.join(', ')}`);
  console.error('  See README.md for MongoDB Atlas, Qdrant, and OpenAI setup steps.\n');
  process.exit(1);
}

if (mode === 'start') {
  const backendDist = path.join(rootDir, 'backend', 'dist', 'index.js');
  const frontendBuild = path.join(rootDir, 'frontend', '.next', 'BUILD_ID');
  if (!fs.existsSync(backendDist) || !fs.existsSync(frontendBuild)) {
    console.error('\n[ViralLens] Production build artifacts are missing.');
    console.error('  Run `npm run build` first, then run `npm run start`.\n');
    process.exit(1);
  }
}
