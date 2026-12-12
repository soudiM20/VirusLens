# ViralLens Engineering Rules & AI Coding Guidelines

## Role & Product Goal
We are building **ViralLens — Chat With Your Documents**, a production-minded multi-tenant RAG SaaS application in TypeScript (Next.js + Tailwind frontend, Express + Node.js backend, MongoDB Atlas + Vector Search, OpenAI).

## Non-Negotiable Architecture & Security Rules
1. **Strict Multi-Tenant Isolation:** Every document query, version operation, deletion, and Atlas Vector Search query MUST filter by `userId` derived exclusively from the verified JWT (`req.user.id`), never from client-supplied parameters.
2. **Active-Version-Only Retrieval:** `documentchunks` documents track `documentVersion` and `isActiveVersion`. RAG queries MUST filter `isActiveVersion: true`. Failed uploads of newer versions must never deactivate or corrupt the previous active version.
3. **Verifiable Grounding & Citations:** Never fabricate answers or citations. Answers must cite only `chunkId`s actually returned from `documentchunks` for that request, resolved server-side to real `documentName`, `pageNumber`, and `excerpt`.
4. **Prompt Injection Defense:** Retrieved PDF text is untrusted data. Wrap context in explicit delimiters and instruct the LLM to ignore directives inside document text.
5. **Hard Deletion:** Deleting a document must purge `documentchunks` vectors, disk files, and MongoDB metadata, using a `DeletionJob` record to retry partial failures.
6. **Modular Backend:** Keep `config`, `controllers`, `routes`, `middleware`, `models`, `services`, `validators`, and `utils` cleanly separated. Keep PDF extraction, chunking, embeddings, vector DB, and RAG in dedicated services.
7. **No Secrets in Repo:** Keep `.env` out of Git; maintain `.env.example` and update `docs/AI_NOTES.md` whenever AI mistakes are caught and fixed.
