"use client";

import { PROVIDERS } from "@/lib/models";
import type { ProviderId } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Small provider-coloured dot used in the selector, sidebar and messages. */
export default function ProviderMark({
  provider,
  className,
}: {
  provider: ProviderId;
  className?: string;
}) {
  const info = PROVIDERS[provider];
  return (
    <span
      aria-hidden
      title={info.label}
      className={cn("inline-block h-2 w-2 shrink-0 rounded-full", className)}
      style={{ backgroundColor: info.accent, boxShadow: `0 0 8px ${info.accent}66` }}
    />
  );
}
