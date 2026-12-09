import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 py-16">
      <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="bg-[#0d1821] px-8 py-8 text-white">
          <p className="text-xs font-semibold tracking-[0.2em] text-slate-400 uppercase">
            MarketingPulse
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">
            Automated Marketing Reporting Platform
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            Connect one Google account, manage client websites, and deliver branded performance
            reports automatically.
          </p>
        </header>
        <div className="space-y-6 px-8 py-6 text-sm text-slate-600">
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Create account
            </Link>
            <Link
              href="/dashboard"
              className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Dashboard
            </Link>
          </div>
          <p className="text-xs text-slate-500">
            Health check:{" "}
            <a href="/api/health" className="font-mono text-sky-700 underline underline-offset-2">
              /api/health
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
