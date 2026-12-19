import Link from "next/link";

export default function SiteHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface-0/80 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="focus-ring flex items-center gap-2 rounded-lg">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/20 text-sm font-bold text-accent">
            R
          </span>
          <span className="text-sm font-semibold tracking-tight">Router</span>
        </Link>

        <nav className="ml-2 hidden items-center gap-1 text-sm text-ink-muted sm:flex">
          <Link
            href="/pricing"
            className="focus-ring rounded-lg px-2.5 py-1.5 hover:bg-surface-2 hover:text-ink"
          >
            Pricing
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {signedIn ? (
            <>
              <Link
                href="/account"
                className="focus-ring rounded-lg px-3 py-1.5 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
              >
                Account
              </Link>
              <Link
                href="/chat"
                className="focus-ring rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white transition hover:brightness-110"
              >
                Open chat
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="focus-ring rounded-lg px-3 py-1.5 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="focus-ring rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white transition hover:brightness-110"
              >
                Start free
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
