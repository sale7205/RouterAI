import Link from "next/link";
import type { ReactNode } from "react";

/** Centred card layout shared by every signed-out account page. */
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-surface-0 px-4 py-12">
      <Link href="/" className="focus-ring mb-8 flex items-center gap-2 rounded-lg">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/20 text-base font-bold text-accent">
          R
        </span>
        <span className="text-base font-semibold tracking-tight">Router</span>
      </Link>
      {children}
    </main>
  );
}
