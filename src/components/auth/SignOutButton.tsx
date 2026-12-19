"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { clearPersonalData } from "@/lib/storage";

export default function SignOutButton() {
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    } finally {
      // Chats kept in this browser are stored per account, so they are not
      // shown to the next person who signs in; only the old shared keys go.
      clearPersonalData();
      window.location.href = "/";
    }
  };

  return (
    <button
      type="button"
      onClick={() => void signOut()}
      disabled={busy}
      className="focus-ring inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-60"
    >
      <LogOut className="h-4 w-4" aria-hidden />
      Sign out
    </button>
  );
}
