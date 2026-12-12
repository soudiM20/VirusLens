# ViralLens REST API Documentation

Base URL (local development): `http://localhost:5000`

All `/api/documents/*` and `/api/chats/*` endpoints require authentication via either:
- `HttpOnly` cookie `virallens_token` (set automatically on login/register; used by the Next.js frontend with `credentials: 'include'`), or
- `Authorization: Bearer <jwt>` header.

Standard error envelope returned on `4xx` / `5xx`:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description",
    "details": [{ "path": "field", "message": "Validation detail" }]
  }
}
```

---

## Health

### `GET /api/health`
- **Auth:** Public
- **Response (`200`):**
```json
{
  "status": "ok",
  "service": "virallens-backend",
  "database": "connected",
  "vectorSearch": "mongodb-atlas",
  "timestamp": "2026-12-11T12:00:00.000Z"
}
```

---

## Authentication (`/api/auth`)

### `POST /api/auth/register`
- **Auth:** Public (Rate limit: `30` requests / 15 min in non-test environments)
- **Request Body (`registerSchema`):**
  - `name`: string (`2..80` chars, trimmed)
  - `email`: valid email (max `254` chars, normalized lowercase)
  - `password`: string (`8..128` chars)
- **Response (`201`):** `{ "user": { "id", "name", "email", "createdAt" }, "token": "<jwt>" }` + sets `HttpOnly` cookie `virallens_token`.
- **Errors:** `400 VALIDATION_ERROR`, `409 EMAIL_EXISTS`, `429 RATE_LIMIT_EXCEEDED`.

### `POST /api/auth/login`
- **Auth:** Public (Rate limit: `30` requests / 15 min)
- **Request Body (`loginSchema`):** `{ "email": string, "password": string (min 1) }`
- **Response (`200`):** `{ "user": { "id", "name", "email", "createdAt" }, "token": "<jwt>" }` + sets `HttpOnly` cookie `virallens_token`.
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `429 RATE_LIMIT_EXCEEDED`.

### `POST /api/auth/logout`
- **Auth:** Public
- **Response (`200`):** `{ "message": "Logged out successfully" }` (clears `virallens_token` cookie).

### `GET /api/auth/me`
- **Auth:** Required
- **Response (`200`):** `{ "user": { "id", "name", "email", "createdAt" } }`
- **Errors:** `401 UNAUTHORIZED`, `401 INVALID_TOKEN`.

---

## Documents (`/api/documents`)

All endpoints enforce `req.user.id` ownership; documents owned by other users return `404 DOCUMENT_NOT_FOUND`.

### `POST /api/documents/upload`
- **Auth:** Required
- **Request:** `multipart/form-data` with single field `file`
- **Validation:**
  - Max size `MAX_FILE_SIZE_MB` (default `25` MB)
  - `.pdf` file extension, MIME `application/pdf` or `application/x-pdf`
  - Non-empty buffer starting with `%PDF-` magic bytes
- **Response (`202`):** `{ "document": DocumentDto, "version": DocumentVersionDto }` (async ingestion starts in background)
- **Errors:** `400 FILE_REQUIRED | EMPTY_FILE | INVALID_FILE_EXTENSION | INVALID_MIME_TYPE | INVALID_PDF_MAGIC_BYTES`, `401 UNAUTHORIZED`, `413 FILE_TOO_LARGE`.

### `GET /api/documents`
- **Auth:** Required
- **Response (`200`):** `{ "documents": DocumentDto[] }` (excludes documents in `'deleting'` state, sorted by `updatedAt` desc).

### `GET /api/documents/:id`
- **Auth:** Required (`id` must be a valid MongoDB ObjectId)
- **Response (`200`):** `{ "document": DocumentDto }`
- **Errors:** `400 VALIDATION_ERROR`, `404 DOCUMENT_NOT_FOUND`.

### `GET /api/documents/:id/versions`
- **Auth:** Required
- **Response (`200`):** `{ "versions": DocumentVersionDto[] }` (sorted by `versionNumber` desc; includes `extractionMetadata` and any `errorMessage`).
- **Errors:** `400 VALIDATION_ERROR`, `404 DOCUMENT_NOT_FOUND`.

### `GET /api/documents/:id/file`
- **Auth:** Required
- **Query:** Optional `?version=<number>` (defaults to `activeVersion ?? latestVersion`)
- **Response (`200`):** Raw PDF stream with `Content-Type: application/pdf`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
- **Errors:** `404 DOCUMENT_NOT_FOUND | VERSION_NOT_FOUND`.

### `POST /api/documents/:id/replace`
- **Auth:** Required
- **Request:** `multipart/form-data` with single field `file` (same PDF validation rules as upload)
- **Behavior:** Increments `latestVersion`, ingests new version independently while keeping `activeVersion` searchable until cutover succeeds.
- **Response (`202`):** `{ "document": DocumentDto, "version": DocumentVersionDto }`
- **Errors:** `404 DOCUMENT_NOT_FOUND`, `409 VERSION_PROCESSING_IN_PROGRESS`, `400`/`413`.

### `POST /api/documents/:id/retry`
- **Auth:** Required
- **Behavior:** Retries ingestion for `latestVersion` when its status is `'failed'` (cleaning any partial vector chunks first).
- **Response (`202`):** `{ "document": DocumentDto, "version": DocumentVersionDto }`
- **Errors:** `404 DOCUMENT_NOT_FOUND | VERSION_NOT_FOUND`, `409 VERSION_NOT_RETRYABLE`.

### `DELETE /api/documents/:id`
- **Auth:** Required
- **Behavior:** Marks document `'deleting'` immediately, purges `documentchunks` vectors, private disk files across all versions, and MongoDB `Document`/`DocumentVersion` records via a durable `DeletionJob`.
- **Response (`200` when immediate, `202` when external store failed and queued for retry):**
```json
{
  "message": "Document deleted successfully",
  "status": "completed",
  "deletedDocumentId": "...",
  "deletedVersionsCount": 2,
  "deletionJobId": "..."
}
```
- **Errors:** `404 DOCUMENT_NOT_FOUND`.

---

## Chats & RAG Q&A (`/api/chats`)

All endpoints enforce `req.user.id` ownership on both chats and scoped documents.

### `POST /api/chats`
- **Auth:** Required
- **Request Body (`createChatSchema`):** `{ "title"?: string (1..160), "documentIds"?: string[] (max 50 ObjectIds) }`
- **Response (`201`):** `{ "chat": ChatDto }`
- **Errors:** `400 VALIDATION_ERROR`, `404 DOCUMENT_NOT_FOUND`.

### `GET /api/chats`
- **Auth:** Required
- **Response (`200`):** `{ "chats": ChatDto[] }` (sorted by `lastMessageAt` desc).

### `GET /api/chats/:chatId`
- **Auth:** Required
- **Response (`200`):** `{ "chat": ChatDto, "messages": ChatMessageDto[] }` (messages sorted chronologically).
- **Errors:** `400 VALIDATION_ERROR`, `404 CHAT_NOT_FOUND`.

### `POST /api/chats/:chatId/messages`
- **Auth:** Required (Rate limit: `30` requests / min)
- **Request Body (`sendMessageSchema`):** `{ "question": string (1..4000), "documentIds"?: string[] (max 50 ObjectIds) }`
- **Behavior:** Runs the RAG retrieval + prompt-defense + OpenAI generation + server-side citation verification pipeline, then persists both `userMessage` and `assistantMessage`.
- **Response (`201`):**
```json
{
  "chat": { "id": "...", "title": "...", "documentIds": [], "lastMessageAt": "..." },
  "userMessage": { "id": "...", "role": "user", "content": "..." },
  "assistantMessage": {
    "id": "...",
    "role": "assistant",
    "content": "Customers may request a refund within 30 days [C1].",
    "grounded": true,
    "citations": [
      {
        "citationId": "C1",
        "documentId": "...",
        "documentName": "Policy.pdf",
        "documentVersion": 2,
        "pageNumber": 1,
        "chunkIndex": 0,
        "pointId": "...",
        "excerpt": "...",
        "score": 0.8412
      }
    ],
    "retrievalStats": {
      "retrievedCount": 1,
      "verifiedCitationCount": 1,
      "model": "gpt-4o-mini"
    }
  }
}
```
- **Errors:** `400 VALIDATION_ERROR`, `404 CHAT_NOT_FOUND | DOCUMENT_NOT_FOUND`, `409 DOCUMENT_NOT_READY`, `429 LLM_RATE_LIMITED | RATE_LIMIT_EXCEEDED`, `502 LLM_FAILED | RAG_INVALID_LLM_RESPONSE | RAG_EMPTY_LLM_RESPONSE`, `503 OPENAI_NOT_CONFIGURED | VECTOR_STORE_ERROR`.

### `DELETE /api/chats/:chatId`
- **Auth:** Required
- **Response (`200`):** `{ "message": "Chat deleted successfully", "deletedChatId": "...", "deletedMessagesCount": 4 }`
- **Errors:** `400 VALIDATION_ERROR`, `404 CHAT_NOT_FOUND`.
