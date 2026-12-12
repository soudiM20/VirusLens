# ViralLens System Architecture

## 1. High-Level Overview

ViralLens separates the Next.js App Router frontend (`frontend/`) from the Express.js TypeScript API server (`backend/`), backed by MongoDB Atlas (metadata, versions, deletion outbox, chat history, and `documentchunks` for Atlas Vector Search), private filesystem PDF storage, and OpenAI (`text-embedding-3-small` and `gpt-4o-mini`).

```mermaid
flowchart LR
  User["Browser (Next.js App Router)"] -->|REST + HttpOnly JWT Cookie| API["Express API (TypeScript)"]
  API -->|Users, Docs, Versions, Chats, DeletionJobs| Mongo["MongoDB Atlas"]
  API -->|Private UUID PDFs| Disk["Private Storage (uploads/<userId>/)"]
  API -->|Batch Embeddings & JSON Chat| OpenAI["OpenAI API"]
  API -->|Filtered Upsert / $vectorSearch / Delete| Mongo["MongoDB Atlas + Vector Search"]
```

---

## 2. Frontend Architecture (`frontend/src/`)

- **Routing & Protection:** Public routes (`/`, `/login`, `/signup`) and authenticated workspace routes (`/dashboard`, `/dashboard/documents`, `/dashboard/chat`) guarded by `AuthGuard` and `AuthContext` (`GET /api/auth/me` via `HttpOnly` cookie; zero tokens in `localStorage`).
- **Shared Workspace State:** `WorkspaceProvider` shares `useDocuments` (smart `2.5s` polling active only during `pending`/`processing`/`deleting`) and `useChats` across the sidebar, `⌘K` global search (`WorkspaceTopBar`), document manager, and chat workspace.
- **API Layer:** `apiClient.ts` centralizes `credentials: 'include'`, error parsing (`ApiClientError`), `401` session-expiration events, and `XMLHttpRequest` upload progress.
- **Citation Viewer:** Displays verified citations side-by-side in a docked split pane on `xl+` viewports (`>= 1280px`) and via a native `<dialog>` slide-over drawer on smaller viewports, backed by authenticated `GET /api/documents/:id/file?version=V#page=N`.

---

## 3. Backend Architecture & Data Schemas (`backend/src/`)

Organized into `config/`, `models/`, `validators/`, `middleware/`, `services/`, `controllers/`, `routes/`, and `utils/`:

- **`User`:** `name`, unique lowercase `email`, `passwordHash` (`bcrypt`, `select: false`).
- **`Document`:** `userId`, `originalFilename`, `storedFileRef`, `mimeType`, `fileSize`, `activeVersion`, `latestVersion`, `status` (`pending | processing | ready | failed | deleting`), `processingStage` (`queued | extracting | chunking | embedding | indexing | null`), `lastError`.
- **`DocumentVersion`:** `documentId`, `userId`, `versionNumber` (unique per `documentId`), `storageRef`, `sha256`, `status` (`pending | processing | ready | superseded | failed`), `extractionMetadata` (`pageCount`, `nonEmptyPageCount`, `emptyPageNumbers`, `tablePagesCount`, `totalCharacters`, `chunkCount`, `extractor`, `isScannedLikely`, `ocrPagesUsed`, `ocrPageNumbers`), `errorMessage`.
- **`DocumentChunk` (`documentchunks`):** `pointId` (unique deterministic UUID v5), `userId`, `documentId`, `documentVersion`, `isActiveVersion`, `chunkIndex`, `text`, `embedding` (1536-dim cosine vector indexed by `virallens_vector_index`), `pageNumber`, `documentName`, `hasTable`.
- **`DeletionJob`:** Durable outbox (`userId`, `documentId`, `storageRefs`, `vectorsDeleted`, `filesDeleted`, `mongoDeleted`, `status`, `attempts`, `nextRetryAt`, `lastError`).
- **`Chat` & `ChatMessage`:** User-owned conversation metadata (`title`, optional default `documentIds`, `lastMessageAt`) and chronological messages storing `scopedDocumentIds`, `grounded` boolean, `citations[]`, and `retrievalStats`.

---

## 4. Document Ingestion, Table Extraction & OCR Pipeline

```mermaid
flowchart TD
  Upload["POST /upload or /:id/replace"] --> Validate["Validate ext, MIME, %PDF- magic bytes, <=25MB"]
  Validate --> SaveDisk["Save to uploads/<userId>/<uuid>.pdf + SHA-256"]
  SaveDisk --> CreateDB["Create DocumentVersion (pending) -> Return 202"]
  CreateDB --> Extract["pdf.service: Page-by-page pdfjs-dist + (x,y) table delimiters"]
  Extract -->|"< 30 chars & graphics present"| OCR["ocr.service: Render PNG (@napi-rs/canvas) + tesseract.js (capped by MAX_OCR_PAGES)"]
  Extract -->|Sufficient native text| Chunk
  OCR --> Chunk["chunking.service: Per-page overlapping chunks (CHUNK_SIZE / CHUNK_OVERLAP)"]
  Chunk --> Embed["embedding.service: Deduplicate + batched OpenAI embeddings + backoff retries"]
  Embed --> Upsert["vector.service: Upsert to MongoDB documentchunks with isActiveVersion=false (UUID v5 pointId)"]
  Upsert --> Cutover["Atomic Cutover: Activate new version, delete old version vectors, mark ready"]
```

- **Long PDFs:** Extraction yields to the Node.js event loop (`setImmediate`) between pages so API requests stay responsive.
- **Crash Recovery:** On startup (`recoverInterruptedIngestions`) and periodic sweep, versions left in `pending`/`processing` have partial vectors cleaned and are safely re-enqueued. Failed versions can also be retried via `POST /api/documents/:id/retry`.

---

## 5. Document Versioning & Deletion Synchronization

### Version Replacement
1. `POST /api/documents/:id/replace` rejects concurrent replacements (`409 VERSION_PROCESSING_IN_PROGRESS`), increments `latestVersion`, and leaves `activeVersion` untouched.
2. New vectors are upserted to `documentchunks` with `isActiveVersion: false`.
3. Only after all new vectors succeed does the worker flip `isActiveVersion: true` on `newVersion`, delete `oldActiveVersion` vectors, mark the old version `'superseded'`, and promote `Document.activeVersion`.
4. Any failure cleans partial `newVersion` vectors and keeps the prior `activeVersion` intact and searchable.

### Coordinated Hard Deletion
1. `DELETE /api/documents/:id` atomically marks `Document.status = 'deleting'`, immediately excluding it from document listings, file downloads, and RAG retrieval.
2. A `DeletionJob` executes three idempotent steps: (a) delete `documentchunks` vectors & verify `count === 0`, (b) delete all private PDF files across versions, (c) remove `DocumentVersion` and `Document` records from MongoDB.
3. If vector or disk cleanup fails partially, HTTP `202` is returned while the document remains hidden and `processPendingDeletionJobs()` retries with exponential backoff.

---

## 6. RAG Pipeline, Prompt-Injection Defense & Citation Verification

```mermaid
sequenceDiagram
  participant Client
  participant API as Chat / RAG Service
  participant DB as MongoDB Atlas
  participant OpenAI
  participant AtlasVector as "Atlas Vector Search"

  Client->>API: POST /api/chats/:chatId/messages { question, documentIds? }
  API->>DB: Verify Chat ownership & ready Document activeVersions
  API->>OpenAI: Embed question (text-embedding-3-small)
  API->>AtlasVector: $vectorSearch topK (filter: userId, isActiveVersion=true, score >= 0.625)
  API->>API: Defense-in-depth verify activeVersion vs MongoDB + trim context budget
  alt Zero ready docs or zero relevant hits
    API-->>Client: Short-circuit grounded=false, citations=[] (no LLM call)
  else Relevant evidence found
    API->>API: Escape </source> tags & wrap in <retrieved_documents>
    API->>OpenAI: JSON completion (system instructions separated from untrusted data)
    API->>API: Verify citedIds against retrieved chunks; fail closed if none valid
    API->>DB: Persist user + assistant ChatMessages with verified citations
    API-->>Client: 201 { chat, userMessage, assistantMessage }
  end
```

---

## 7. Security & Multi-Tenant Isolation

- **Auth & Cookies:** Passwords hashed with `bcrypt` (cost `12` in dev/prod). JWT stored in `HttpOnly` cookie (`SameSite=lax` configurable via `COOKIE_SAME_SITE`, `Secure` in production).
- **Backend Ownership:** Every document, version, PDF file stream, chat, and message query filters by `req.user.id`.
- **Vector Isolation:** `searchActiveUserVectors()` unconditionally requires `userId` and `isActiveVersion: true` in `$vectorSearch.filter` (indexed in `virallens_vector_index`), backed by a second `DocumentModel.activeVersion` check in `ragRetrieval.service.ts`.
- **Upload & Parser Safety:** Strict `.pdf` + MIME + `%PDF-` magic-byte checks, UUID-only disk paths, `MAX_FILE_SIZE_MB` & `MAX_OCR_PAGES` caps, and `X-Content-Type-Options: nosniff` on file streaming.
- **Rate Limiting & Secrets:** `helmet`, restricted `CORS`, per-route rate limiters (`authRateLimiter`, `chatRateLimiter`, `apiRateLimiter`), `trust proxy` in production, and key-redacting logging.
