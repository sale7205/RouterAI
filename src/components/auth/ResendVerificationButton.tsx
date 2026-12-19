"use client";

import { useState } from "react";

export default function ResendVerificationButton() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  const send = async () => {
    setState("sending");
    try {
      const response = await fetch("/api/auth/email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      setState(response.ok ? "sent" : "failed");
    } catch {
      setState("failed");
    }
  };

  if (state === "sent") return <span className="text-xs font-medium">Sent — check your inbox.</span>;

  return (
    <button
      type="button"
      onClick={() => void send()}
      disabled={state === "sending"}
      className="focus-ring rounded-md border border-amber-500/40 px-2.5 py-1 text-xs font-medium transition hover:bg-amber-500/10 disabled:opacity-60"
    >
      {state === "sending" ? "Sending…" : state === "failed" ? "Try again" : "Resend email"}
    </button>
  );
}
