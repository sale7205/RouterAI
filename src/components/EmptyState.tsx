"use client";

import { Code2, FileText, KeyRound, Languages, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ClientProviderAccess } from "@/lib/account-types";
import { getModelOrDefault, PROVIDERS } from "@/lib/models";

const SUGGESTIONS = [
  {
    icon: Code2,
    title: "Explain & refactor code",
    prompt:
      "Explain what this function does, then suggest one clean improvement:\n\n```js\nconst f = (a) => a.reduce((x, y) => x + y, 0) / a.length;\n```",
  },
  {
    icon: FileText,
    title: "Summarise a document",
    prompt:
      "Summarise the following text in five bullet points, then give one sentence of critique:\n\n",
  },
  {
    icon: Languages,
    title: "Translate with nuance",
    prompt:
      "Translate this into natural Japanese, and explain any phrase where a literal translation would read oddly:\n\n",
  },
  {
    icon: Sparkles,
    title: "Compare the agents",
    prompt:
      "In one short paragraph, describe your strengths compared to other frontier models, and say which model you are.",
  },
];

interface EmptyStateProps {
  modelId: string;
  mode: "self-hosted" | "saas";
  providerAccess: ClientProviderAccess;
  planName: string;
  included: boolean;
  onPick: (prompt: string) => void;
  onOpenSettings?: () => void;
}

export default function EmptyState({
  modelId,
  mode,
  providerAccess,
  planName,
  included,
  onPick,
  onOpenSettings,
}: EmptyStateProps) {
  const model = getModelOrDefault(modelId);
  const provider = PROVIDERS[model.provider];
  const selfHosted = mode === "self-hosted";
  const noKeysAtAll = selfHosted && providerAccess.readyProviders.length === 0;
  const missingSelectedKey =
    selfHosted && !noKeysAtAll && !providerAccess.available[model.provider];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10">
      <h1 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
        One chat, every frontier agent.
      </h1>
      <p className="mt-2 text-center text-sm text-ink-muted">
        Talking to <span className="font-medium text-ink">{model.label}</span> · switch
        between Claude, GPT-6 Astra &amp; Sol, Gemini 4, DeepSeek, Kimi, Grok and Mistral
        any time.
      </p>

      {noKeysAtAll && (
        <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-warn">
          <div className="flex items-start gap-3">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Add your API keys in .env.local to start chatting</p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">
                Copy <code className="rounded bg-black/20 px-1 py-0.5 font-mono">.env.local.example</code>{" "}
                to <code className="rounded bg-black/20 px-1 py-0.5 font-mono">.env.local</code>,
                paste any provider keys you have (or a single{" "}
                <code className="rounded bg-black/20 px-1 py-0.5 font-mono">AI_GATEWAY_API_KEY</code>
                ), and restart the dev server.
              </p>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="focus-ring mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 px-2.5 py-1 text-xs font-medium transition hover:bg-amber-500/15"
                >
                  View all supported .env keys
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {missingSelectedKey && (
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">
              {provider.label} needs{" "}
              <code className="rounded bg-black/20 px-1 py-0.5 font-mono text-xs">
                {provider.envVar}
              </code>{" "}
              in .env.local
            </p>
            <p className="mt-1 text-xs opacity-90">
              Pick one of your connected providers from the model selector above, or add{" "}
              <code className="font-mono">{provider.envVar}</code> and restart the server.
            </p>
          </div>
        </div>
      )}

      {!selfHosted && !included && (
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">
              {model.label} is not included in the {planName} plan.
            </p>
            <p className="mt-1 opacity-90">
              Pick another model, or{" "}
              <Link href="/pricing" className="focus-ring underline underline-offset-2">
                compare plans
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      <div className="mt-8 grid gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map(({ icon: Icon, title, prompt }) => (
          <button
            key={title}
            type="button"
            onClick={() => onPick(prompt)}
            className="focus-ring group rounded-xl border border-line bg-surface-1 p-3 text-left transition hover:border-accent/40 hover:bg-surface-2"
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Icon className="h-4 w-4 text-accent" aria-hidden />
              {title}
            </span>
            <span className="mt-1 block truncate text-xs text-ink-faint">
              {prompt.split("\n")[0]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
