"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { takeFragmentToken } from "./fragment-token";

export default function ResetPasswordForm() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Held in memory only; the fragment is cleared from the address bar.
  useEffect(() => setToken(takeFragmentToken()), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !token) return;
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: { message?: string } };
      if (data.ok) {
        window.location.href = "/chat";
        return;
      }
      setError(data.error?.message ?? "Something went wrong.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  if (token === undefined) return null;

  if (token === null) {
    return (
      <div className="w-full max-w-sm text-center">
        <h1 className="text-xl font-semibold tracking-tight">This link is incomplete</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Open the link straight from the email, or ask for a new one.
        </p>
        <Link
          href="/forgot-password"
          className="focus-ring mt-6 inline-flex rounded-lg border border-line px-4 py-2 text-sm font-medium hover:bg-surface-2"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Every device signed in to this account will be signed out.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium">New password</span>
          <input
            type="password"
            required
            minLength={10}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
          />
          <span className="mt-1 block text-xs text-ink-faint">At least 10 characters.</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium">Repeat it</span>
          <input
            type="password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
          />
        </label>

        {error && (
          <p className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-danger">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="focus-ring flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Set password and sign in
        </button>
      </form>
    </div>
  );
}
