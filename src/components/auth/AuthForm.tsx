"use client";

import { AlertCircle, Github, Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { safeNextPath } from "@/lib/safe-redirect";
import Turnstile, { type TurnstileHandle } from "./Turnstile";

interface AuthFormProps {
  mode: "login" | "register";
  providers: { google: boolean; github: boolean };
  /** Present when bot protection is on; sign-up then needs a Turnstile token. */
  turnstileSiteKey?: string | null;
  nonce?: string;
}

const OAUTH_ERRORS: Record<string, string> = {
  cancelled: "That sign-in was cancelled.",
  state_missing: "The sign-in attempt expired. Try again.",
  state_mismatch: "The sign-in attempt could not be verified. Try again.",
  provider_not_configured: "That sign-in method is not enabled yet.",
  unknown_provider: "That sign-in method is not available.",
  oauth_failed: "That sign-in did not complete. Try again.",
  account_disabled: "This account has been disabled. Contact support if you think this is a mistake.",
};

export default function AuthForm({ mode, providers, turnstileSiteKey, nonce }: AuthFormProps) {
  const params = useSearchParams();
  const next = params.get("next");
  const oauthError = params.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const [error, setError] = useState<string | null>(
    oauthError ? (OAUTH_ERRORS[oauthError] ?? "That sign-in did not complete.") : null,
  );

  const isRegister = mode === "register";
  const anyOAuth = providers.google || providers.github;
  const needsCaptcha = isRegister && Boolean(turnstileSiteKey);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (needsCaptcha && !turnstileToken) {
      setError("Complete the security check first.");
      return;
    }
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister
            ? { email, password, name: name || undefined, turnstileToken: turnstileToken ?? undefined }
            : { email, password },
        ),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };

      if (data.ok) {
        // A full navigation, so the server re-reads the new session cookie.
        window.location.href = safeNextPath(next);
        return;
      }
      setError(data.error?.message ?? "Something went wrong.");
      // A Turnstile token is single-use, spent or not.
      turnstile.current?.reset();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">
        {isRegister ? "Create your account" : "Welcome back"}
      </h1>
      <p className="mt-2 text-sm text-ink-muted">
        {isRegister
          ? "The free plan includes usage on the fast models. No card required."
          : "Sign in to pick up where you left off."}
      </p>

      {anyOAuth && (
        <>
          {/* Plain anchors on purpose: these hit a server route that issues a
              redirect to the provider. next/link would try to client-route it. */}
          <div className="mt-6 space-y-2">
            {providers.google && (
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a
                href="/api/auth/oauth/google"
                className="focus-ring flex w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-surface-1 px-3 py-2.5 text-sm font-medium transition hover:bg-surface-2"
              >
                <GoogleMark />
                Continue with Google
              </a>
            )}
            {providers.github && (
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a
                href="/api/auth/oauth/github"
                className="focus-ring flex w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-surface-1 px-3 py-2.5 text-sm font-medium transition hover:bg-surface-2"
              >
                <Github className="h-4 w-4" aria-hidden />
                Continue with GitHub
              </a>
            )}
          </div>

          <div className="my-6 flex items-center gap-3 text-xs text-ink-faint">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={submit} className={anyOAuth ? "space-y-3" : "mt-6 space-y-3"}>
        {isRegister && (
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">Name (optional)</span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
            />
          </label>
        )}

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

        <label className="block text-sm">
          <span className="mb-1.5 block font-medium">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={isRegister ? "new-password" : "current-password"}
            className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
          />
          {isRegister && (
            <span className="mt-1 block text-xs text-ink-faint">
              At least 10 characters.
            </span>
          )}
        </label>

        {!isRegister && (
          <p className="-mt-1 text-right text-xs">
            <Link href="/forgot-password" className="focus-ring rounded text-ink-muted hover:text-accent hover:underline">
              Forgot password?
            </Link>
          </p>
        )}

        {needsCaptcha && turnstileSiteKey && (
          <Turnstile
            ref={turnstile}
            siteKey={turnstileSiteKey}
            action="register"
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
          {isRegister ? "Create account" : "Sign in"}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-ink-muted">
        {isRegister ? "Already have an account? " : "New here? "}
        <Link
          href={isRegister ? "/login" : "/register"}
          className="focus-ring rounded text-accent hover:underline"
        >
          {isRegister ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9z" />
      <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1 .7-2.3 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
    </svg>
  );
}
