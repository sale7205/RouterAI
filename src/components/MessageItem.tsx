"use client";

import {
  AlertCircle,
  Brain,
  Check,
  ChevronRight,
  Copy,
  RefreshCw,
  User,
} from "lucide-react";
import { useState } from "react";
import { formatMoney } from "@/lib/account-types";
import { getModelOrDefault } from "@/lib/models";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import Markdown from "./Markdown";
import ProviderMark from "./ProviderMark";
import TypingIndicator from "./TypingIndicator";

function formatTokens(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`;
  return String(count);
}

interface MessageItemProps {
  message: ChatMessage;
  /** True while this specific message is still being streamed. */
  streaming: boolean;
  onRegenerate?: () => void;
}

export default function MessageItem({
  message,
  streaming,
  onRegenerate,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);
  const isUser = message.role === "user";
  const model = message.modelId ? getModelOrDefault(message.modelId) : null;

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  if (isUser) {
    return (
      <article className="flex animate-fade-in justify-end gap-3 px-4 py-3">
        <div className="max-w-[min(42rem,85%)] rounded-2xl rounded-br-md border border-line bg-surface-2 px-4 py-2.5">
          <p className="whitespace-pre-wrap break-words text-[15px] leading-7">
            {message.content}
          </p>
        </div>
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-surface-1 text-ink-muted">
          <User className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">You</span>
        </span>
      </article>
    );
  }

  return (
    <article className="group flex animate-fade-in gap-3 px-4 py-3">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-surface-1">
        {model ? (
          <ProviderMark provider={model.provider} />
        ) : (
          <Brain className="h-3.5 w-3.5 text-ink-muted" aria-hidden />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <header className="mb-1 flex items-center gap-2 text-xs text-ink-faint">
          <span className="font-medium text-ink-muted">
            {model?.label ?? "Assistant"}
          </span>
          {streaming && !message.content && <TypingIndicator label="thinking" />}
        </header>

        {message.reasoning && (
          <div className="mb-3 overflow-hidden rounded-xl border border-line bg-surface-1/60">
            <button
              type="button"
              onClick={() => setShowReasoning((v) => !v)}
              className="focus-ring flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-2"
            >
              <ChevronRight
                className={cn("h-3.5 w-3.5 transition", showReasoning && "rotate-90")}
                aria-hidden
              />
              <Brain className="h-3.5 w-3.5" aria-hidden />
              Reasoning
              {streaming && !message.content && (
                <span className="ml-auto text-ink-faint">streaming…</span>
              )}
            </button>
            {showReasoning && (
              <p className="whitespace-pre-wrap border-t border-line px-3 py-2 font-mono text-xs leading-relaxed text-ink-muted">
                {message.reasoning}
              </p>
            )}
          </div>
        )}

        {message.content && <Markdown content={message.content} />}

        {streaming && message.content && (
          <span
            aria-hidden
            className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-blink bg-accent align-middle"
          />
        )}

        {message.error && (
          <div className="mt-2 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="break-words">{message.error}</p>
              {onRegenerate && (
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="focus-ring mt-2 inline-flex items-center gap-1.5 rounded-md border border-red-500/30 px-2 py-1 text-xs font-medium hover:bg-red-500/15"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  Retry
                </button>
              )}
            </div>
          </div>
        )}

        {!streaming && message.content && (
          <footer className="mt-2 flex flex-wrap items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={copyMessage}
              className="focus-ring inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-faint hover:bg-surface-2 hover:text-ink"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-ok" aria-hidden />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
            {onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                className="focus-ring inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-faint hover:bg-surface-2 hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                Regenerate
              </button>
            )}
            {message.usage && (
              <span className="ml-auto font-mono text-[11px] tabular-nums text-ink-faint">
                {formatTokens(message.usage.inputTokens)} in ·{" "}
                {formatTokens(message.usage.outputTokens)} out
                {typeof message.usage.costUsd === "number" && message.usage.costUsd > 0
                  ? ` · ${formatMoney(message.usage.costUsd)}`
                  : ""}
              </span>
            )}
          </footer>
        )}
      </div>
    </article>
  );
}
