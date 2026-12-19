"use client";

import Script from "next/script";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";

/**
 * Cloudflare Turnstile widget. The script is loaded with the page's CSP nonce
 * (passed down from the server), so the strict script policy stays intact; the
 * challenge itself runs in a Cloudflare iframe allowed by `frame-src`.
 */

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: "auto" | "light" | "dark";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  /** Tokens are single-use: call after every submit attempt. */
  reset: () => void;
}

interface TurnstileProps {
  siteKey: string;
  action: "register" | "forgot-password";
  nonce?: string;
  onToken: (token: string | null) => void;
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const Turnstile = forwardRef<TurnstileHandle, TurnstileProps>(function Turnstile(
  { siteKey, action, nonce, onToken },
  ref,
) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const tokenCallback = useRef(onToken);
  tokenCallback.current = onToken;

  const render = useCallback(() => {
    if (!container.current || !window.turnstile || widgetId.current) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action,
      theme: "auto",
      callback: (token) => tokenCallback.current(token),
      "expired-callback": () => tokenCallback.current(null),
      "error-callback": () => tokenCallback.current(null),
    });
  }, [siteKey, action]);

  useEffect(() => {
    render();
    return () => {
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [render]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      tokenCallback.current(null);
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    },
  }));

  return (
    <>
      <Script src={SCRIPT_SRC} nonce={nonce} strategy="afterInteractive" onReady={render} />
      <div ref={container} className="min-h-[65px]" />
    </>
  );
});

export default Turnstile;
