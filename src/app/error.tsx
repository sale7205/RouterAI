"use client";

import Link from "next/link";

/**
 * Shown when a page throws. The error itself has already been reported on the
 * server (src/instrumentation.ts); the user only sees a reference they can
 * quote to support, never the message or stack.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-surface-0 px-4 text-center">
      <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-muted">
        The problem has been logged. Try again, and if it keeps happening, contact support
        {error.digest ? (
          <>
            {" "}
            with reference <span className="font-mono text-ink">{error.digest}</span>
          </>
        ) : null}
        .
      </p>
      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={reset}
          className="focus-ring rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
        >
          Try again
        </button>
        <Link
          href="/"
          className="focus-ring rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2"
        >
          Home
        </Link>
      </div>
    </main>
  );
}
