"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

/** Opens Stripe's Billing Portal for cards, invoices and cancellation. */
export default function PortalButton() {
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await response.json()) as { url?: string };
      if (data.url) window.location.href = data.url;
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={busy}
      className="focus-ring inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium transition hover:bg-surface-2 disabled:opacity-60"
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      Billing
    </button>
  );
}
