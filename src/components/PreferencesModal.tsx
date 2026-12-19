"use client";

import { CheckCircle2, CircleDashed, ExternalLink, KeyRound, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import {
  formatMoney,
  type ChatAccount,
  type ClientProviderAccess,
} from "@/lib/account-types";
import { PROVIDERS, PROVIDER_IDS } from "@/lib/models";
import type { AppSettings } from "@/lib/storage";
import { cn } from "@/lib/utils";
import ProviderMark from "./ProviderMark";

interface PreferencesModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  account: ChatAccount;
  providerAccess: ClientProviderAccess;
  remainingUsd: number;
  sessionSpendUsd?: number;
}

export default function PreferencesModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  account,
  providerAccess,
  remainingUsd,
  sessionSpendUsd = 0,
}: PreferencesModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selfHosted = account.mode === "self-hosted";
  const pct =
    account.allowanceUsd > 0
      ? Math.min(100, (account.spentUsd / account.allowanceUsd) * 100)
      : 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preferences-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="my-auto w-full max-w-xl animate-fade-in rounded-2xl border border-line bg-surface-1 shadow-2xl">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="preferences-title" className="text-base font-semibold tracking-tight">
            {selfHosted ? "API Keys & Preferences" : "Preferences"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="focus-ring rounded-lg p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>

        <div className="scrollbar-slim max-h-[75vh] space-y-6 overflow-y-auto px-5 py-5">
          {selfHosted ? (
            <section className="rounded-xl border border-line bg-surface-2/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="h-4 w-4 text-accent" aria-hidden />
                  Connected providers (.env)
                </span>
                <span className="rounded-full border border-line bg-surface-1 px-2 py-0.5 text-[11px] text-ink-muted">
                  {providerAccess.gatewayConfigured
                    ? "Vercel AI Gateway active"
                    : `${providerAccess.readyProviders.length}/${PROVIDER_IDS.length} ready`}
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                Add keys to <code className="rounded bg-surface-0 px-1 py-0.5 font-mono text-[11px]">.env.local</code>{" "}
                and restart the server. Keys are read only on the server and never sent to your browser.
              </p>

              <ul className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-0">
                {PROVIDER_IDS.map((id) => {
                  const info = PROVIDERS[id];
                  const hasDirect = providerAccess.directKeys[id];
                  const isReady = providerAccess.available[id];
                  return (
                    <li
                      key={id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium text-ink">
                          <ProviderMark provider={id} />
                          <span className="truncate">{info.label}</span>
                        </div>
                        <code className="mt-0.5 block font-mono text-[11px] text-ink-faint">
                          {info.envVar}
                        </code>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                            isReady
                              ? "bg-emerald-500/10 text-ok"
                              : "bg-surface-2 text-ink-faint",
                          )}
                        >
                          {isReady ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden />
                          ) : (
                            <CircleDashed className="h-3 w-3" aria-hidden />
                          )}
                          {hasDirect
                            ? "Connected"
                            : isReady
                              ? "Via Gateway"
                              : "Not set"}
                        </span>
                        <a
                          href={info.consoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="focus-ring inline-flex items-center gap-0.5 rounded text-[11px] text-accent hover:underline"
                        >
                          Get key
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden />
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {sessionSpendUsd > 0 && (
                <p className="mt-2.5 text-[11px] text-ink-faint">
                  Estimated API spend this session:{" "}
                  <span className="font-mono text-ink-muted">
                    {formatMoney(sessionSpendUsd)}
                  </span>
                </p>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-line bg-surface-2/40 p-4">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium">{account.planName} plan</span>
                <Link
                  href="/account"
                  className="focus-ring inline-flex items-center gap-1 rounded text-xs text-accent hover:underline"
                >
                  Account &amp; billing
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </Link>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-xs text-ink-muted">
                {formatMoney(account.spentUsd)} of {formatMoney(account.allowanceUsd)} used ·{" "}
                {formatMoney(remainingUsd)} left · {account.requestsToday}/
                {account.dailyRequestLimit} messages today
              </p>
            </section>
          )}

          <section>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-faint">
              Conversation defaults
            </h3>

            <label className="block text-sm">
              <span className="mb-1.5 block font-medium">System prompt</span>
              <textarea
                rows={3}
                value={settings.systemPrompt}
                placeholder="Optional. Applies to every model, on every new message."
                onChange={(event) => onUpdateSettings({ systemPrompt: event.target.value })}
                className="scrollbar-slim focus-ring w-full resize-y rounded-lg border border-line bg-surface-0 px-3 py-2 text-sm outline-none placeholder:text-ink-faint"
              />
            </label>

            <label className="mt-4 block text-sm">
              <span className="mb-1.5 flex items-center justify-between font-medium">
                Temperature
                <span className="font-mono text-xs text-ink-muted">
                  {settings.temperature.toFixed(2)}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.temperature}
                onChange={(event) =>
                  onUpdateSettings({ temperature: Number(event.target.value) })
                }
                className="w-full accent-[rgb(var(--accent))]"
              />
              <span className="mt-1 block text-[11px] text-ink-faint">
                Ignored by reasoning models that fix their own sampling (GPT-6 Astra &amp; Sol,
                GPT-5, DeepSeek Thinking).
              </span>
            </label>
          </section>

          <section className="rounded-xl border border-line bg-surface-2/30 p-4 text-xs leading-relaxed text-ink-muted">
            {selfHosted
              ? "Running in self-hosted .env mode: conversations stay locally in your browser. Only the messages you send are forwarded from your server to the chosen provider API."
              : "When chat sync is on, conversations are encrypted before they are saved to your account; otherwise they stay in this browser. Only the messages you send are forwarded to the model provider, and only for as long as it takes to answer."}
          </section>
        </div>
      </div>
    </div>
  );
}
