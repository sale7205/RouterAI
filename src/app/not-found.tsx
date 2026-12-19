import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-surface-0 px-4 text-center">
      <p className="font-mono text-sm text-ink-faint">404</p>
      <h1 className="mt-2 text-xl font-semibold tracking-tight">This page does not exist</h1>
      <Link
        href="/"
        className="focus-ring mt-6 rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2"
      >
        Back home
      </Link>
    </main>
  );
}
