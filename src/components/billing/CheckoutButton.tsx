"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface CheckoutButtonProps {
  planId?: string;
  packId?: string;
  label: string;
  signedIn: boolean;
  featured?: boolean;
  subtle?: boolean;
}

/** Starts a Stripe Checkout session and hands the browser over to Stripe. */
export default function CheckoutButton({
  planId,
  packId,
  label,
  signedIn,
  featured,
  subtle,
}: CheckoutButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (!signedIn) {
      // Sign-up first, then come back to the same choice.
      const next = planId ? `/pricing?plan=${planId}` : "/pricing";
      router.push(`/register?next=${encodeURIComponent(next)}`);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(planId ? { planId } : { packId }),
      });
      const data = (await response.json()) as {
        url?: string;
        error?: { message?: string };
      };
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setError(data.error?.message ?? "Could not start checkout.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy}
        className={cn(
          "focus-ring flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:opacity-60",
          subtle
            ? "border border-line text-ink hover:bg-surface-2"
            : featured
              ? "bg-accent text-white hover:brightness-110"
              : "border border-line text-ink hover:bg-surface-2",
        )}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {label}
      </button>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
