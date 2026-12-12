'use client';

import {
  ArrowRight,
  CheckCircle2,
  FileText,
  History,
  Lock,
  SearchCheck,
  ShieldCheck,
  Table2,
  Trash2
} from 'lucide-react';
import Link from 'next/link';
import { Logo } from '@/components/layout/Logo';
import { useAuth } from '@/contexts/AuthContext';

export default function LandingPage() {
  const { user, isLoading } = useAuth();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-slate-900">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-slate-900">
              How it works
            </a>
            <a href="#security" className="hover:text-slate-900">
              Security &amp; Privacy
            </a>
          </nav>
          <div className="flex items-center gap-2.5">
            {!isLoading && user ? (
              <Link
                href="/dashboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
              >
                Open workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="border-b border-slate-200/80 bg-slate-50/70 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-3xl text-center">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-2xs">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Evidence-grounded RAG with verified page citations
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
                Ask questions across your PDFs. Trust every answer with the exact page.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-slate-600 sm:text-lg">
                ViralLens turns contracts, manuals, policies, and table-heavy reports into a
                private searchable workspace. Every answer is verified against retrieved passages
                and links directly to the source page—or tells you when the answer isn&apos;t there.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={user ? '/dashboard/chat' : '/signup'}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white shadow-xs hover:bg-blue-700 sm:w-auto"
                >
                  Start chatting with documents
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href={user ? '/dashboard/documents' : '/login'}
                  className="inline-flex h-11 w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-6 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50 sm:w-auto"
                >
                  {user ? 'Manage documents' : 'Sign in to workspace'}
                </Link>
              </div>
            </div>

            {/* Product Preview Card */}
            <div className="mx-auto mt-14 max-w-4xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  <FileText className="h-4 w-4 text-slate-700" aria-hidden="true" />
                  <span>Scoped to: Master_Services_Agreement_v2.pdf, Pricing_2026.pdf</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Verified citations
                </span>
              </div>
              <div className="mt-4 space-y-4">
                <div className="ml-auto max-w-xl rounded-xl bg-slate-900 px-4 py-3 text-sm text-white">
                  What is the termination notice period and enterprise seat pricing?
                </div>
                <div className="max-w-2xl rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-800">
                  <p className="leading-relaxed">
                    Either party may terminate with 30 days written notice before renewal{' '}
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs text-slate-800">
                      [C1]
                    </span>
                    . The Enterprise tier is $199/month for up to 50 seats{' '}
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs text-slate-800">
                      [C2]
                    </span>
                    .
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                      <FileText className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Master_Services_Agreement_v2.pdf · Page 4
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                      <FileText className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Pricing_2026.pdf · Page 2
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                Built for real decisions, not guesswork
              </h2>
              <p className="mt-2 text-sm text-slate-600 sm:text-base">
                Designed around the exact failure modes teams hit with long, changing, or sensitive PDFs.
              </p>
            </div>
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <SearchCheck className="h-5 w-5 text-slate-900" aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  Verified Citations Only
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Every citation is checked server-side against retrieved vector chunks with exact page numbers and excerpts.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <Table2 className="h-5 w-5 text-slate-900" aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  Tables &amp; Scanned OCR
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Spatial PDF parsing preserves multi-column tables, with OCR fallback for scanned image pages.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <History className="h-5 w-5 text-slate-900" aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  Atomic Document Versions
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Replace documents safely—answers come strictly from the active version, never stale drafts.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <Trash2 className="h-5 w-5 text-slate-900" aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  Verifiable Hard Deletion
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Deleting a file removes it from disk, MongoDB metadata, and vector chunks with automatic retry sync.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-y border-slate-200/80 bg-slate-50/70 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">How ViralLens works</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Step 01
                </span>
                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  Upload &amp; Extract PDFs
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Files are validated by magic bytes, extracted page-by-page with table preservation, chunked with overlap, and embedded.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Step 02
                </span>
                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  Scope &amp; Ask in Plain Language
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Query one document or your entire library. Retrieval filters strictly by your user ID and active document versions.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Step 03
                </span>
                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  Inspect Source Excerpts &amp; Pages
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Click any citation chip to inspect the verbatim source passage and open the exact PDF page in the citation viewer.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Security & Privacy */}
        <section id="security" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="rounded-2xl border border-slate-200 bg-slate-950 p-8 text-white sm:p-10">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Security &amp; Multi-Tenant Isolation
                </div>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight">
                  Your documents stay yours. Untrusted text stays sandboxed.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  Every API endpoint and MongoDB Atlas Vector Search query enforces authenticated user ownership
                  on the backend. Retrieved PDF passages are delimited as untrusted data to defend
                  against prompt-injection instructions hidden inside third-party documents.
                </p>
                <div className="mt-6">
                  <Link
                    href="/signup"
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-5 text-sm font-medium text-slate-950 hover:bg-slate-100"
                  >
                    Create a private workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <Logo />
          <p>ViralLens — Private, grounded document Q&amp;A built with TypeScript, Next.js, Express &amp; MongoDB Atlas Vector Search.</p>
        </div>
      </footer>
    </div>
  );
}
