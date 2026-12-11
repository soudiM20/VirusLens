# AI Development Transparency & Engineering Notes

## 1. AI Coding Tools & Rules Used
- **Primary Environment:** Google Antigravity IDE (`Claude` / `Gemini` agentic workflow).
- **Project Rules File:** [CLAUDE.md](file:///C:/Users/SOUDIPTA/.gemini/antigravity/scratch/virallens/CLAUDE.md) — enforced strict tenant isolation, active-version-only retrieval, verifiable server-side citations, untrusted-data prompt boundaries, hard deletion across all stores, and modular TypeScript services.
- **Web Guidance Tooling:** `modern-web-guidance` skill (`dialog`, `autofill-sign-up-form`, `autofill-sign-in-form`, `validate-input-after-interaction`, `responsive-table` guides) consulted prior to building the frontend.

---

## 2. Representative Prompts Used During Development
1. **Architecture & Audit First:** *"Read `ViralLens_Take-Home.pdf` completely. Do not write code yet. Produce requirement analysis, architecture, folder structure, database schemas, API endpoints, RAG pipeline, security architecture, versioning/deletion strategy, and wait for approval."*
2. **Modular Backend Progression:** Implemented one module at a time—Module 1 (Auth), Module 2 (Upload + PDF Extraction + Chunking), Module 3 (OpenAI Embeddings + Qdrant + OCR + Versioning + Deletion Sync), Module 4 (RAG + Prompt Defense + Citation Verification + Chat History)—running `tsc --noEmit` and Vitest after each stage.
3. **Frontend & Visual Refinement:** Built the Next.js + Tailwind SaaS frontend against inspected backend contracts, then incorporated 3 UI reference screenshots into a unified design (grouped sidebar with live counters, status filter tabs, `⌘K` search, split-pane citation viewer) while explicitly rejecting dummy buttons or unsupported file formats.

---

## 3. What AI Helped Implement
- Complete TypeScript monorepo (`backend/` Express + Mongoose + Qdrant + OpenAI + `pdfjs-dist` + `tesseract.js`; `frontend/` Next.js App Router + Tailwind CSS).
- Spatial `(x, y)` PDF table column reconstruction and per-page overlapping chunker.
- Deterministic UUID v5 Qdrant indexing, atomic version replacement cutover, and `DeletionJob` retry synchronization.
- Prompt-injection XML sanitization and fail-closed server-side citation verification.
- 62 automated Vitest tests (51 backend + 11 frontend) plus live headless browser QA.

---

## 4. Real Mistakes Caught & How They Were Corrected

These issues actually occurred during development and were caught by TypeScript compilation, automated tests, and live browser QA:

1. **`pdfjs-dist` v5 removed `isEvalSupported` (`TS2353`)**
   - *Mistake:* AI-generated `getDocument({ ..., isEvalSupported: false })` assumed an older PDF.js option.
   - *How Caught:* `npm --prefix backend run typecheck` failed with `TS2353` on `DocumentInitParameters`.
   - *Fix:* Inspected `node_modules/pdfjs-dist/types/src/display/api.d.ts` and removed the unsupported property.

2. **`pdfjs-dist` synthetic whitespace spacers masked table columns**
   - *Mistake:* `reconstructPageLayout()` in `pdf.service.ts` initially kept all items with `str.length > 0`, including `" "` items.
   - *How Caught:* Unit and integration tests using `pdf-lib` multi-column fixtures failed (`tablePagesCount` expected `1`, received `0`). Inspecting raw `page.getTextContent().items` revealed `pdfjs-dist` synthesizes full-width `" "` spacer items across column gaps, making the computed gap between adjacent cells `0`.
   - *Fix:* Skipped whitespace-only items (`if (raw.str.trim().length === 0) continue;`), restoring accurate ` | ` column delimiters (`Plan | Monthly Price | Seats`).

3. **`@napi-rs/canvas` `ReturnType<typeof createCanvas>` resolved to `SvgCanvas`**
   - *Mistake:* Typing canvas helpers via `ReturnType<typeof createCanvas>` resolved to the last TypeScript overload (`SvgCanvas`), causing `TS2741` / `TS2339` (`toBuffer` missing).
   - *How Caught:* `npm --prefix backend run typecheck`.
   - *Fix:* Imported `Canvas` directly from `@napi-rs/canvas` and typed context via `ReturnType<Canvas['getContext']>`.

4. **Inert top-layer `<dialog>` inside `xl:hidden` + auto-loaded PDF `<iframe>` in live browser**
   - *Mistake:* On `/dashboard/chat`, `CitationDrawer` (`<dialog>`) was rendered inside `<div className="xl:hidden">` and still called `dialog.showModal()` at `1440px` desktop. Because `showModal()` promotes `<dialog>` to the browser top layer and marks the rest of the page inert—while `xl:hidden` hid the dialog itself—the docked split-pane `Close` button became unclickable, and the auto-mounted PDF `<iframe>` navigated to `chrome-extension:` viewer URLs.
   - *How Caught:* Live browser QA subagent testing `http://localhost:3000/dashboard/chat` at `1440x900` (jsdom unit tests passed without catching CSS `display: none` vs. top-layer interaction).
   - *Fix:* Used `window.matchMedia('(min-width: 1280px)')` in `dashboard/chat/page.tsx` so only ONE citation viewer (either docked `<aside>` or `<CitationDrawer>`) mounts for the current viewport, and made inline PDF `<iframe>` loading opt-in via a `Preview PDF page` toggle.

5. **Next.js ignoring monorepo root `.env`**
   - *Mistake:* `.env.example` lived at the repo root while Next.js reads `.env*` only inside `frontend/` by default.
   - *How Caught:* Final environment configuration audit before Stage 7.
   - *Fix:* Updated `frontend/next.config.ts` to read `NEXT_PUBLIC_API_URL` from `../.env` when unset, and added `scripts/preflight.mjs` so `npm run dev` / `npm run start` validates the single root `.env` cleanly.

---

## 5. Manual Review & Verification Boundaries
- Security boundaries (tenant filters, magic-byte validation, prompt delimiters, citation verification) and all 62 automated tests were verified locally against `mongodb-memory-server` and in-memory mocks.
- Live external cloud integrations (MongoDB Atlas, Qdrant Cloud, OpenAI API, and live `tesseract.js` OCR on real scanned documents) remain unverified until real credentials are supplied in `.env`.
