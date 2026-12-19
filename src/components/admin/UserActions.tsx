"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Action = "adjust_credit" | "revoke_sessions" | "disable" | "enable" | "verify_email";

interface UserActionsProps {
  userId: string;
  disabled: boolean;
  verified: boolean;
  isSelf: boolean;
}

const buttonClass =
  "focus-ring rounded-lg border border-line px-3 py-2 text-sm hover:bg-surface-2 disabled:opacity-50";

export default function UserActions({ userId, disabled, verified, isSelf }: UserActionsProps) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const run = async (action: Action, payload: Record<string, unknown>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setBusy(action);
    setError(null);
    setDone(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: { message?: string } };
      if (!data.ok) {
        setError(data.error?.message ?? "The action failed.");
        return;
      }
      setDone("Done.");
      setAmount("");
      setNote("");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  };

  const amountUsd = Number(amount);
  const noteValue = note.trim();
  const optionalNote = noteValue || undefined;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold">Adjust top-up balance</h3>
        <p className="mt-1 text-xs text-ink-muted">
          Positive adds credit, negative takes it away. The reason is required and is written to
          the ledger and the audit log.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
          <label>
            <span className="sr-only">Amount in USD</span>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="USD, e.g. 5"
              className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
            />
          </label>
          <label>
            <span className="sr-only">Reason</span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="Reason (also used for the buttons below)"
              className="focus-ring w-full rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none"
            />
          </label>
          <button
            type="button"
            disabled={
              busy !== null || !Number.isFinite(amountUsd) || amountUsd === 0 || noteValue.length < 3
            }
            onClick={() =>
              void run(
                "adjust_credit",
                { amountUsd, note: noteValue },
                `${amountUsd > 0 ? "Add" : "Remove"} $${Math.abs(amountUsd).toFixed(2)} ${
                  amountUsd > 0 ? "to" : "from"
                } this balance?`,
              )
            }
            className="focus-ring inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy === "adjust_credit" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Apply
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {!verified && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("verify_email", { note: optionalNote }, "Mark this email as verified?")}
            className={buttonClass}
          >
            Mark email verified
          </button>
        )}
        {!isSelf && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run("revoke_sessions", { note: optionalNote }, "Sign this user out of every device?")
            }
            className={buttonClass}
          >
            Sign out everywhere
          </button>
        )}
        {!isSelf && disabled && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("enable", { note: optionalNote }, "Re-enable this account?")}
            className={buttonClass}
          >
            Re-enable account
          </button>
        )}
        {!isSelf && !disabled && (
          <button
            type="button"
            disabled={busy !== null || noteValue.length < 3}
            title={noteValue.length < 3 ? "Write a reason first" : undefined}
            onClick={() =>
              void run(
                "disable",
                { note: noteValue },
                "Disable this account? They are signed out at once and cannot sign in until re-enabled.",
              )
            }
            className="focus-ring rounded-lg border border-red-500/40 px-3 py-2 text-sm text-danger hover:bg-red-500/10 disabled:opacity-50"
          >
            Disable account
          </button>
        )}
      </div>

      {error && (
        <p className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-danger">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {done && <p className="text-xs text-emerald-500">{done}</p>}
    </div>
  );
}
