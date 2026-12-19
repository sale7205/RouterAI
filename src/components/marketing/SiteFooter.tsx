import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-ink-faint sm:flex-row sm:items-center">
        <p>© {new Date().getFullYear()} Router</p>
        <nav className="flex gap-4 sm:ml-auto">
          <Link href="/pricing" className="focus-ring rounded hover:text-ink-muted">
            Pricing
          </Link>
          <Link href="/terms" className="focus-ring rounded hover:text-ink-muted">
            Terms
          </Link>
          <Link href="/privacy" className="focus-ring rounded hover:text-ink-muted">
            Privacy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
