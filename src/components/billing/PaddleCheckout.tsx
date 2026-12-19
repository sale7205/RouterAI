"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

interface PaddleApi {
  Environment: { set: (environment: "sandbox") => void };
  Initialize: (options: {
    token: string;
    eventCallback?: (event: { name?: string }) => void;
    checkout?: { settings?: Record<string, unknown> };
  }) => void;
  Checkout: { open: (options: { transactionId: string }) => void };
}

declare global {
  interface Window {
    Paddle?: PaddleApi;
  }
}

const TRANSACTION_ID = /^txn_[a-z0-9]{10,40}$/;

/**
 * Opens Paddle's checkout for a transaction the server already created. The
 * page is the "default payment link" configured in Paddle; the transaction id
 * arrives as `_ptxn`, and what is being bought was fixed server-side.
 */
export default function PaddleCheckout({
  token,
  environment,
  nonce,
  successUrl,
}: {
  token: string;
  environment: "sandbox" | "production";
  nonce?: string;
  successUrl: string;
}) {
  const [state, setState] = useState<"loading" | "open" | "closed" | "invalid" | "done">("loading");
  const transactionId = useRef<string | null>(null);
  const initialised = useRef(false);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("_ptxn");
    transactionId.current = id && TRANSACTION_ID.test(id) ? id : null;
    if (!transactionId.current) setState("invalid");
  }, []);

  const start = useCallback(() => {
    const paddle = window.Paddle;
    if (!paddle || initialised.current || !transactionId.current) return;
    initialised.current = true;

    if (environment === "sandbox") paddle.Environment.set("sandbox");
    paddle.Initialize({
      token,
      checkout: { settings: { displayMode: "overlay", theme: "dark", successUrl } },
      eventCallback: (event) => {
        if (event.name === "checkout.loaded") setState("open");
        if (event.name === "checkout.completed") setState("done");
        if (event.name === "checkout.closed") setState((s) => (s === "done" ? s : "closed"));
      },
    });
    // Paddle.js opens `_ptxn` by itself; this covers versions that do not.
    window.setTimeout(() => {
      setState((current) => {
        if (current === "loading" && transactionId.current) {
          paddle.Checkout.open({ transactionId: transactionId.current });
        }
        return current;
      });
    }, 1500);
  }, [environment, successUrl, token]);

  return (
    <div className="w-full max-w-sm text-center">
      {state !== "invalid" && (
        <Script
          src="https://cdn.paddle.com/paddle/v2/paddle.js"
          nonce={nonce}
          strategy="afterInteractive"
          onReady={start}
        />
      )}

      {state === "loading" && (
        <>
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-accent" aria-hidden />
          <p className="mt-4 text-sm text-ink-muted">Opening secure checkout…</p>
        </>
      )}
      {state === "open" && <p className="text-sm text-ink-muted">Complete your purchase in the checkout window.</p>}
      {state === "done" && (
        <>
          <h1 className="text-xl font-semibold tracking-tight">Payment received</h1>
          <p className="mt-2 text-sm text-ink-muted">Your account updates within a few seconds.</p>
          <Link href="/account" className="focus-ring mt-6 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white">
            Go to your account
          </Link>
        </>
      )}
      {state === "closed" && (
        <>
          <h1 className="text-xl font-semibold tracking-tight">Checkout closed</h1>
          <p className="mt-2 text-sm text-ink-muted">Nothing was charged.</p>
          <div className="mt-6 flex justify-center gap-2">
            <Link href="/pricing" className="focus-ring rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2">
              Back to plans
            </Link>
          </div>
        </>
      )}
      {state === "invalid" && (
        <>
          <h1 className="text-xl font-semibold tracking-tight">This checkout link is not valid</h1>
          <Link href="/pricing" className="focus-ring mt-6 inline-flex rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2">
            Choose a plan
          </Link>
        </>
      )}
    </div>
  );
}
