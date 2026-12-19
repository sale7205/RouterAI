"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

interface CodeBlockProps {
  language?: string;
  /** Highlighted nodes produced by rehype-highlight. */
  children: ReactNode;
  /** Plain source text, used for the clipboard. */
  rawText: string;
}

export default function CodeBlock({ language, children, rawText }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawText);
      } else {
        // Fallback for insecure origins where the async clipboard is blocked.
        const area = document.createElement("textarea");
        area.value = rawText;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [rawText]);

  return (
    <figure className="group relative my-4 overflow-hidden rounded-xl border border-line bg-surface-2/40">
      <figcaption className="flex items-center justify-between border-b border-line bg-surface-2/60 px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Code copied" : "Copy code"}
          className="focus-ring inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-muted transition hover:bg-surface-3 hover:text-ink"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-ok" aria-hidden />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              Copy
            </>
          )}
        </button>
      </figcaption>
      <pre className="scrollbar-slim">{children}</pre>
    </figure>
  );
}
