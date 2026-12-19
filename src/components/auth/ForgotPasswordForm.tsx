"use client";

import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import Turnstile, { type TurnstileHandle } from "./Turnstile";

export default function ForgotPasswordForm({
  turnstileSiteKey,
  nonce,
}: {
  turnstileSiteKey: string | null;
  nonce?: string;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstile = useRef<TurnstileHandle>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (turnstileSiteKey && !turnstileToken) {
      setError("Complete the security check first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, turnstileToken: turnstileToken ?? undefined }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        message?: string;
        error?: { message?: string };
      };
      if (data.ok) {
        setSent(data.message ?? "Check your inbox.");
      } else {
        setError(data.error?.message ?? "Something went wrong.");
        turnstile.current?.reset();
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="w-full max-w-sm text-center">
        <MailCheck className="mx-auto h-8 w-8 text-accent" aria-hidden />
        <h1 className="mt-4 text-xl font-semibold tracking-tight">Check your inbox</h1>
        <p className="mt-2 text-sm text-ink-muted">{sent}</p>
        <Link href="/login" className="focus-ring mt-6 inline-block rounded text-sm text-accent hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Enter the email you signed up with and we will send you a link to choose a new password.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
          />
        </label>

        {turnstileSiteKey && (
          <Turnstile
            ref={turnstile}
            siteKey={turnstileSiteKey}
            action="forgot-password"
            nonce={nonce}
            onToken={setTurnstileToken}
          />
        )}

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
          Send reset link
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-muted">
        Remembered it?{" "}
        <Link href="/login" className="focus-ring rounded text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
