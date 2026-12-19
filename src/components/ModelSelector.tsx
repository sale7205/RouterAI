"use client";

import { Brain, Check, ChevronDown, Lock, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ClientProviderAccess } from "@/lib/account-types";
import { getModelOrDefault, modelsByProvider, planCoversModel, tierOf } from "@/lib/models";
import { cn } from "@/lib/utils";
import ProviderMark from "./ProviderMark";

interface ModelSelectorProps {
  modelId: string;
  onChange: (modelId: string) => void;
  mode: "self-hosted" | "saas";
  providerAccess: ClientProviderAccess;
  /** Billing tiers the current plan covers (SaaS mode). */
  planTiers: string[];
  planName: string;
  onOpenSettings?: () => void;
  disabled?: boolean;
}

const TIER_LABEL: Record<string, string> = {
  economy: "Fast",
  standard: "Standard",
  premium: "Frontier",
};

export default function ModelSelector({
  modelId,
  onChange,
  mode,
  providerAccess,
  planTiers,
  planName,
  onOpenSettings,
  disabled,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const active = getModelOrDefault(modelId);
  const selfHosted = mode === "self-hosted";
  const activeIncluded = selfHosted || planCoversModel(planTiers, active.id);
  const activeReady = providerAccess.available[active.provider];

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = modelsByProvider();
    if (!q) return all;
    return all
      .map(({ provider, models }) => {
        const providerMatch =
          provider.label.toLowerCase().includes(q) ||
          provider.id.toLowerCase().includes(q) ||
          provider.envVar.toLowerCase().includes(q);
        const filtered = providerMatch
          ? models
          : models.filter(
              (m) =>
                m.label.toLowerCase().includes(q) ||
                m.id.toLowerCase().includes(q) ||
                m.description.toLowerCase().includes(q),
            );
        return { provider, models: filtered };
      })
      .filter((group) => group.models.length > 0);
  }, [query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    requestAnimationFrame(() => searchRef.current?.focus());
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "focus-ring flex items-center gap-2 rounded-lg border border-line bg-surface-1 px-3 py-1.5 text-sm font-medium transition",
          "hover:border-ink-faint/60 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <ProviderMark provider={active.provider} />
        <span className="max-w-[11rem] truncate">{active.label}</span>
        {selfHosted && !activeReady && (
          <span className="hidden rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-warn sm:inline">
            No key
          </span>
        )}
        {!selfHosted && !activeIncluded && (
          <Lock className="h-3.5 w-3.5 text-warn" aria-hidden />
        )}
        <ChevronDown
          className={cn("h-4 w-4 text-ink-faint transition", open && "rotate-180")}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 z-40 mt-2 flex max-h-[75vh] w-[24rem] max-w-[calc(100vw-2rem)] animate-fade-in flex-col overflow-hidden rounded-xl border border-line bg-surface-1 shadow-2xl shadow-black/40"
        >
          <div className="border-b border-line p-2">
            <label className="flex items-center gap-2 rounded-lg border border-line bg-surface-0 px-2.5 py-1.5 text-sm focus-within:border-accent/50">
              <Search className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search models (Opus, Astra, Sol, Gemini, DeepSeek…)"
                aria-label="Search models"
                className="w-full bg-transparent text-xs text-ink outline-none placeholder:text-ink-faint"
              />
            </label>
          </div>

          <div className="scrollbar-slim flex-1 overflow-y-auto p-1.5">
            {groups.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-ink-faint">
                No models match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              groups.map(({ provider, models }) => {
                const providerReady = providerAccess.available[provider.id];
                return (
                  <div key={provider.id} className="mb-1.5 last:mb-0">
                    <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-2">
                      <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                        <ProviderMark provider={provider.id} />
                        {provider.label}
                      </span>
                      {selfHosted && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                            providerReady
                              ? "bg-emerald-500/10 text-ok"
                              : "bg-surface-2 font-mono text-ink-faint",
                          )}
                        >
                          {providerReady
                            ? providerAccess.gatewayConfigured &&
                              !providerAccess.directKeys[provider.id]
                              ? "Gateway"
                              : "Ready"
                            : provider.envVar}
                        </span>
                      )}
                    </div>

                    {models.map((model) => {
                      const selected = model.id === active.id;
                      const included = selfHosted || planCoversModel(planTiers, model.id);
                      const dimmed = selfHosted ? !providerReady : !included;
                      return (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            onChange(model.id);
                            setOpen(false);
                          }}
                          className={cn(
                            "focus-ring flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition",
                            selected ? "bg-accent/15" : "hover:bg-surface-2",
                            dimmed && "opacity-65",
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium">
                                {model.label}
                              </span>
                              <span className="shrink-0 rounded border border-line px-1 text-[10px] text-ink-faint">
                                {selfHosted
                                  ? model.contextLabel
                                  : TIER_LABEL[tierOf(model.id)] ?? model.contextLabel}
                              </span>
                              {model.exposesReasoning && (
                                <span
                                  title="Supports reasoning / chain of thought"
                                  className="inline-flex shrink-0 items-center text-ink-faint"
                                >
                                  <Brain className="h-3 w-3" aria-hidden />
                                </span>
                              )}
                              {!selfHosted && !included && (
                                <Lock
                                  className="h-3 w-3 shrink-0 text-warn"
                                  aria-hidden
                                />
                              )}
                            </span>
                            <span className="mt-0.5 block text-xs leading-snug text-ink-muted">
                              {model.description}
                            </span>
                          </span>
                          {selected && (
                            <Check
                              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                              aria-hidden
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-line px-3 py-2 text-[11px] text-ink-faint">
            {selfHosted ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  {providerAccess.gatewayConfigured
                    ? "All providers unlocked via AI Gateway"
                    : `${providerAccess.readyProviders.length} of ${modelsByProvider().length} providers configured in .env`}
                </span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenSettings();
                    }}
                    className="focus-ring rounded text-accent hover:underline"
                  >
                    API status
                  </button>
                )}
              </div>
            ) : (
              <>
                Locked models are outside the {planName} plan.{" "}
                <Link href="/pricing" className="focus-ring rounded text-accent hover:underline">
                  Compare plans
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
