# ViralLens — Chat With Your Documents

A full-stack, multi-tenant Retrieval-Augmented Generation (RAG) SaaS application built from scratch in TypeScript. Users sign up privately, upload complex or scanned PDFs, manage document versions and deletions, and ask natural-language questions answered strictly from their own documents with verifiable page-level citations.

---

## 1. Main Features

- **Private User Accounts:** Registration, login, logout, and session persistence using `bcrypt` password hashing and `HttpOnly` JWT cookies.
- **Secure PDF Ingestion:** Drag-and-drop PDF upload with real progress tracking, `.pdf`/MIME/`%PDF-` magic-byte validation, private UUID storage, and non-blocking async processing.
- **Table & Scanned-PDF Support:** Page-by-page `pdfjs-dist` extraction that preserves page numbers and reconstructs multi-column tables (` | ` delimiters), plus selective per-page OCR fallback (`@napi-rs/canvas` + `tesseract.js`) capped by `MAX_OCR_PAGES`.
- **Atomic Document Versioning:** Replace documents safely—new versions ingest independently and only become searchable after embedding & vector cutover succeed; failed replacements preserve the last valid active version.
- **Verifiable Hard Deletion:** Deleting a document immediately hides it from retrieval and synchronizes deletion across Qdrant vectors, private disk files, and MongoDB using a retryable `DeletionJob` outbox.
- **Grounded RAG & Citation Verification:** Queries filter strictly by `userId` and `isActiveVersion: true`, escape delimiter tags to defend against prompt injection in untrusted PDFs, verify every LLM citation ID server-side, and fail closed (`grounded: false`) when evidence is insufficient.
- **SaaS Workspace UI:** Landing page, login/signup pages, overview dashboard, filterable document table with version history modal, `⌘K` global search, multi-document chat workspace, and split-pane/drawer citation viewer.

---

## 2. Interface Overview

- **Landing Page (`/`):** Hero CTA, feature breakdown, workflow overview, and security summary.
- **Auth (`/login`, `/signup`):** Accessible `<form>` validation, password visibility toggle, and expired-session handling.
- **Overview & All Documents (`/dashboard`, `/dashboard/documents`):** Welcome banner, live summary metrics, sky-blue PDF upload dropzone, status filter tabs (`All files`, `Ready`, `Processing`, `Failed`), live stage badges (`Pending`, `Extracting`, `Chunking text`, `Processing embeddings`, `Indexing vectors`, `Ready`, `Failed`, `Deleting`), Details/Version modal, Replace modal, Retry button, and permanent Delete confirmation.
- **AI Chat Workspace (`/dashboard/chat`):** Date-grouped conversation sidebar (`Today`, `Yesterday`, `Earlier`) with search, multi-document scope picker, grounded vs. insufficient-evidence message badges, clickable `[C1]` citation chips, and a docked side-by-side (`xl+`) / slide-over (`< xl`) Citation Viewer with verbatim excerpts and `Open Page N` PDF access.

---

## 3. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons |
| **Backend** | Node.js, Express.js, TypeScript, Zod, Multer 2, Helmet, Express Rate Limit |
| **Database** | MongoDB Atlas (Mongoose) |
| **Vector Store** | Qdrant (`@qdrant/js-client-rest`) |
| **AI & PDF/OCR** | OpenAI SDK (`text-embedding-3-small`, `gpt-4o-mini`), `pdfjs-dist`, `@napi-rs/canvas`, `tesseract.js` |
| **Auth** | JWT (`jsonwebtoken`, `HttpOnly` cookies + Bearer fallback), `bcrypt` |
| **Testing** | Vitest, Supertest, `mongodb-memory-server`, React Testing Library, `pdf-lib` |

---

## 4. Architecture & RAG Workflow

Detailed diagrams and module breakdowns are documented in:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API.md](docs/API.md)
- [docs/AI_NOTES.md](docs/AI_NOTES.md)

**RAG Pipeline Summary:**
1. Embed the user's question (`text-embedding-3-small`).
2. Search Qdrant with mandatory `{ userId, isActiveVersion: true }` and optional ready `documentIds` filters (`RAG_TOP_K`, `RAG_MIN_SCORE`).
3. Cross-check returned chunks against live MongoDB `Document.activeVersion` (defense-in-depth) and cap context by `RAG_MAX_CONTEXT_CHARS`.
4. Short-circuit without calling the LLM if no ready documents or relevant chunks match.
5. Escape delimiter tags in retrieved chunks (`<retrieved_documents> / <source>`), instruct the LLM to treat document text strictly as untrusted data, and require structured JSON (`{ answered, answer, citedIds }`).
6. Resolve `citedIds` server-side against actual retrieved chunks; strip invalid IDs and fail closed if an affirmative answer lacks verified citations.

---

## 5. Installation & Environment Setup

### Prerequisites
- Node.js `>= 20` (developed on `v24.14.0`) and npm `>= 10`
- A **MongoDB Atlas** cluster URI (or local MongoDB URI)
- A **Qdrant** instance (Qdrant Cloud URL + API key, or local Qdrant via Docker)
- An **OpenAI API key**

### 1. Install all dependencies
```bash
npm run install:all
```

### 2. Configure environment variables
Copy `.env.example` to `.env` in the repository root:
```bash
cp .env.example .env
```

Edit `.env` with real values (both `backend/` and `frontend/` read from this single root `.env`):

| Variable | Description | Example / Default |
|---|---|---|
| `PORT` | Express API port | `5000` |
| `NODE_ENV` | `development` \| `production` | `development` |
| `FRONTEND_URL` | Allowed CORS & iframe origin | `http://localhost:3000` |
| `COOKIE_SAME_SITE` | Cookie policy (`lax` locally; `none` if cross-site HTTPS) | `lax` |
| `JWT_SECRET` | Random secret (`>= 16` chars, `32+` recommended) | *(required)* |
| `JWT_EXPIRES_IN` | JWT expiration | `7d` |
| `MONGODB_URI` | MongoDB Atlas connection string | *(required)* |
| `QDRANT_URL` | Qdrant Cloud or local URL | `http://localhost:6333` |
| `QDRANT_API_KEY` | Qdrant Cloud API key (blank for local) | *(optional locally)* |
| `QDRANT_COLLECTION` | Qdrant collection name | `virallens_chunks` |
| `OPENAI_API_KEY` | OpenAI API key | *(required)* |
| `OPENAI_EMBEDDING_MODEL` | Embedding model | `text-embedding-3-small` |
| `OPENAI_CHAT_MODEL` | Chat completion model | `gpt-4o-mini` |
| `EMBEDDING_BATCH_SIZE` | Chunks per embedding batch | `50` |
| `EMBEDDING_DIMENSIONS` | Vector size matching embedding model | `1536` |
| `RAG_TOP_K` | Max chunks retrieved per question | `8` |
| `RAG_MIN_SCORE` | Minimum cosine similarity gate | `0.25` |
| `RAG_MAX_CONTEXT_CHARS` | Context budget sent to LLM | `12000` |
| `RAG_MAX_OUTPUT_TOKENS` | Max LLM output tokens | `900` |
| `MAX_FILE_SIZE_MB` | Max PDF upload size | `25` |
| `MAX_OCR_PAGES` | Max scanned pages OCR'd per PDF | `30` |
| `OCR_MIN_PAGE_CHARS` | Native-text threshold before OCR fallback | `30` |
| `UPLOAD_DIR` | Private PDF storage directory (relative to `backend/`) | `./uploads` |
| `CHUNK_SIZE` | Target chunk size in characters | `1200` |
| `CHUNK_OVERLAP` | Chunk overlap in characters | `200` |
| `INGESTION_RECOVERY_MS` | Recovery/deletion retry sweep interval (ms) | `60000` |
| `NEXT_PUBLIC_API_URL` | Public URL of Express API used by Next.js | `http://localhost:5000` |

### Database, Qdrant & OpenAI Setup Notes
- **MongoDB Atlas:** Create a cluster, allow your IP (or `0.0.0.0/0` for cloud hosts), create a DB user, and paste the `mongodb+srv://...` URI into `MONGODB_URI`. Mongoose creates indexes automatically.
- **Qdrant:** Create a free cluster in Qdrant Cloud (or run `docker compose up -d qdrant` if Docker is installed—*note: `docker-compose.yml` is provided, though not executed in an environment without Docker*). On startup, `ensureQdrantCollection()` automatically creates `virallens_chunks` (`1536` Cosine dimensions) and payload indexes (`userId`, `documentId`, `documentVersion`, `isActiveVersion`, `pageNumber`).
- **OpenAI:** Set `OPENAI_API_KEY` in `.env` with billing enabled for `text-embedding-3-small` and `gpt-4o-mini`.

---

## 6. One-Command Startup

### Development (One Command)
```bash
npm run dev
```
Runs `scripts/preflight.mjs` (validating `.env` with clear actionable errors if keys are missing/placeholder), then starts Express (`http://localhost:5000`) and Next.js (`http://localhost:3000`) together via `concurrently`.

### Production Build & Start (One Command)
```bash
npm run build && npm run start
```

---

## 7. Testing

Run all type-checks and automated tests across backend and frontend:
```bash
npm run typecheck
npm test
```

- **Backend (`npm --prefix backend test`):** 12 Vitest suites (51 tests) using `mongodb-memory-server`, real `pdfjs-dist` + `pdf-lib` PDF generation, and deterministic mocked OpenAI/Qdrant clients.
- **Frontend (`npm --prefix frontend test`):** 4 Vitest + React Testing Library suites (11 tests).
- **Important Honesty Note:** Automated suites and live browser QA used `mongodb-memory-server` and mocked OpenAI/Qdrant clients. Live cloud connectivity against MongoDB Atlas, Qdrant Cloud, and OpenAI API must be verified with your real `.env` credentials.

---

## 8. Deployment Instructions

- **Backend (`backend/`):** Deploy as a Node.js service (`npm install && npm run build`, start `npm run start`). Attach persistent disk storage if storing PDFs on `UPLOAD_DIR`, or mount a persistent volume. Set `NODE_ENV=production`, `FRONTEND_URL=https://your-frontend-domain`, and `COOKIE_SAME_SITE=none` if the frontend and backend live on different root domains (or `lax` if under the same root domain/reverse proxy).
- **Frontend (`frontend/`):** Deploy to Vercel or any Node host (`npm install && npm run build`, start `npm run start`), setting `NEXT_PUBLIC_API_URL=https://your-api-domain`.

---

## 9. Technical Decisions, Trade-Offs, Exclusions & Risks

### Key Decisions & Trade-Offs
- **In-Process Ingestion + MongoDB Recovery vs. Redis/BullMQ:** Chose a durable MongoDB state machine (`DocumentVersion` + startup `recoverInterruptedIngestions()` + `DeletionJob` outbox) over adding Redis, minimizing operational complexity while preserving crash recovery. Trade-off: horizontal scaling across multiple backend replicas would require moving job locking to Redis or MongoDB distributed leases.
- **Spatial Coordinate Table Parsing vs. External Python Microservices:** Reconstructs multi-column tables directly in TypeScript via `pdfjs-dist` `(x, y)` coordinates and runs OCR fallback via `@napi-rs/canvas` + `tesseract.js`. Trade-off: zero Python sidecars, though deeply nested/borderless multi-line tables can still lose layout fidelity.
- **Strict Server-Side JSON Citation Verification (Non-Streaming):** Waiting for the structured JSON response before rendering lets the server validate every citation ID and fail closed if unverified. Trade-off: higher time-to-first-token compared to SSE streaming.
- **Local Private Disk Storage vs. S3/GCS:** Stores PDFs under `<UPLOAD_DIR>/<userId>/<uuid>.pdf` for zero external bucket setup; easily swappable behind `storage.service.ts`.

### Features Intentionally Excluded
- Token-by-token SSE streaming (to enforce pre-display citation verification within the 48h scope).
- Non-PDF file formats (DOCX/XLSX/HTML) and multi-turn conversational query rewriting.
- Multi-user shared workspaces/RBAC, OAuth social login, and billing/credits.

### Biggest Engineering & Product Risks
1. **Complex PDF Layouts & Heavy Scanned Docs:** Borderless multi-line tables and large scanned PDFs (> `MAX_OCR_PAGES`) can degrade extraction accuracy or latency; OCR is sequential and memory-bounded, and docs exceeding `MAX_OCR_PAGES` fail explicitly rather than silently dropping pages.
2. **External Service Latency / Quotas:** OpenAI rate limits or Qdrant transient outages can delay ingestion or chat; mitigated via exponential backoff retries and partial-deletion outbox recovery.
3. **Cross-Origin Cookie Deployment Misconfiguration:** Deploying frontend and backend on separate root domains without HTTPS and `COOKIE_SAME_SITE=none` will cause browsers to withhold `HttpOnly` cookies.
4. **Ephemeral Container Disks:** Deploying `backend/` on ephemeral-filesystem hosts (without a persistent volume) will lose uploaded PDFs on redeploy, breaking `GET /api/documents/:id/file` previews while vectors remain in Qdrant.
