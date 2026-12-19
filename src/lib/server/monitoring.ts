import { redactSecrets } from "./redact";

/**
 * Error reporting without a vendor SDK in the request path.
 *
 * Every report is written to stderr as one JSON line, which any log drain
 * (Vercel, Fly, Render, CloudWatch, Datadog) can index and alert on. When
 * SENTRY_DSN is set, the same report is also posted to Sentry's envelope
 * endpoint — a plain HTTPS call, so there is no SDK to keep patched and no
 * client-side script to allow through the CSP.
 *
 * What is sent is deliberately thin: the error type, a redacted message and
 * stack, where it happened, and an opaque user id. Never request bodies, never
 * chat content, never emails.
 */

export interface ErrorContext {
  /** Where it happened, e.g. "api/chat" or "stripe-webhook". */
  where: string;
  userId?: string;
  /** Small, non-sensitive facts (status codes, event types). */
  tags?: Record<string, string | number | boolean | undefined>;
}

interface ParsedDsn {
  endpoint: string;
  publicKey: string;
  dsn: string;
}

let parsedDsn: ParsedDsn | null | undefined;

function sentryTarget(): ParsedDsn | null {
  if (parsedDsn !== undefined) return parsedDsn;
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return (parsedDsn = null);
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+|\/+$/g, "");
    if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(projectId)) {
      throw new Error("bad dsn");
    }
    parsedDsn = {
      endpoint: `https://${url.host}/api/${projectId}/envelope/`,
      publicKey: url.username,
      dsn,
    };
  } catch {
    console.warn("[monitoring] SENTRY_DSN is not a valid https DSN; ignoring it.");
    parsedDsn = null;
  }
  return parsedDsn;
}

function describe(error: unknown): { type: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      type: error.name || "Error",
      message: redactSecrets(error.message).slice(0, 2_000),
      stack: error.stack ? redactSecrets(error.stack).slice(0, 8_000) : undefined,
    };
  }
  return { type: "NonError", message: redactSecrets(String(error)).slice(0, 2_000) };
}

function cleanTags(tags: ErrorContext["tags"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags ?? {})) {
    if (value === undefined) continue;
    out[key.slice(0, 32)] = redactSecrets(String(value)).slice(0, 200);
  }
  return out;
}

export function reportError(error: unknown, context: ErrorContext): void {
  const info = describe(error);
  const tags = cleanTags(context.tags);
  // Web Crypto, so this module also works in the edge runtime (middleware).
  const eventId = crypto.randomUUID().replace(/-/g, "");

  console.error(
    JSON.stringify({
      level: "error",
      time: new Date().toISOString(),
      eventId,
      where: context.where,
      userId: context.userId,
      error: info,
      tags,
    }),
  );

  const target = sentryTarget();
  if (!target) return;

  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "production",
    release: process.env.SENTRY_RELEASE ?? process.env.VERCEL_GIT_COMMIT_SHA,
    transaction: context.where,
    tags: { where: context.where, ...tags },
    user: context.userId ? { id: context.userId } : undefined,
    exception: { values: [{ type: info.type, value: info.message }] },
    extra: { stack: info.stack },
  };

  const body = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn: target.dsn }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");

  // Fire and forget, with a short timeout: reporting must never slow down or
  // break the request that failed.
  void fetch(target.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.publicKey}, sentry_client=router/1.0`,
    },
    body,
    signal: AbortSignal.timeout(3_000),
  }).catch(() => {});
}

/** Structured warning line, for things an operator should notice. */
export function logWarning(message: string, tags?: ErrorContext["tags"]): void {
  console.warn(
    JSON.stringify({
      level: "warn",
      time: new Date().toISOString(),
      message: redactSecrets(message),
      tags: cleanTags(tags),
    }),
  );
}
