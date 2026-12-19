"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { takeFragmentToken } from "./fragment-token";

type State = "working" | "done" | "failed";

export default function VerifyEmail() {
  const [state, setState] = useState<State>("working");
  const [message, setMessage] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // Strict mode runs effects twice in development; a token works once.
    if (started.current) return;
    started.current = true;

    const token = takeFragmentToken();
    if (!token) {
      setState("failed");
      setMessage("This link is incomplete. Open it straight from the email.");
      return;
    }

    void (async () => {
      try {
        const response = await fetch("/api/auth/email/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await response.json()) as { ok?: boolean; error?: { message?: string } };
        if (data.ok) {
          setState("done");
        } else {
          setState("failed");
          setMessage(data.error?.message ?? "That link did not work.");
        }
      } catch {
        setState("failed");
        setMessage("Could not reach the server. Try the link again.");
      }
    })();
  }, []);

  return (
    <div className="w-full max-w-sm text-center">
      {state === "working" && (
        <>
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-accent" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Confirming your email…</h1>
        </>
      )}
      {state === "done" && (
        <>
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Email confirmed</h1>
          <p className="mt-2 text-sm text-ink-muted">Your account is ready to use.</p>
          <Link
            href="/chat"
            className="focus-ring mt-6 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
          >
            Start chatting
          </Link>
        </>
      )}
      {state === "failed" && (
        <>
          <XCircle className="mx-auto h-8 w-8 text-danger" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">That link did not work</h1>
          <p className="mt-2 text-sm text-ink-muted">{message}</p>
          <p className="mt-6 text-sm text-ink-muted">
            Sign in and use <span className="font-medium text-ink">Resend email</span> to get a new one.
          </p>
          <Link
            href="/login"
            className="focus-ring mt-4 inline-flex rounded-lg border border-line px-4 py-2 text-sm font-medium hover:bg-surface-2"
          >
            Sign in
          </Link>
        </>
      )}
    </div>
  );
}
