import { PROVIDERS } from "@/lib/models";
import type { ProviderId } from "@/lib/types";
import { isSelfHosted } from "./mode";
import { redactSecrets } from "./redact";
import { reportError } from "./monitoring";

export class ProviderError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "provider_error") {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.code = code;
  }
}

export class MissingKeyError extends ProviderError {
  constructor(provider: ProviderId) {
    const info = PROVIDERS[provider];
    const message = isSelfHosted()
      ? `${info.label} is not configured yet. Add ${info.envVar} to your .env.local file and restart the server (or set AI_GATEWAY_API_KEY for all providers).`
      : `${info.label} models are temporarily unavailable. Try another model, or contact support if it persists.`;
    super(message, 503, "provider_unavailable");
    this.name = "MissingKeyError";
  }
}

/** Turns an upstream non-2xx response into a message worth showing a user. */
export async function toProviderError(
  provider: ProviderId,
  response: Response,
): Promise<ProviderError> {
  const info = PROVIDERS[provider];
  const raw = await readBoundedText(response);
  const detail = extractDetail(raw);
  const suffix = detail ? ` — ${detail}` : "";

  switch (response.status) {
    case 401:
    case 403:
      reportError(new Error(`credentials rejected — check ${info.envVar}${suffix}`), {
        where: "provider",
        tags: { provider, status: response.status },
      });
      return new ProviderError(
        isSelfHosted()
          ? `${info.label} rejected your API key (${info.envVar}). Check .env.local and restart the server.${suffix}`
          : `${info.label} models are temporarily unavailable. Try another model, or contact support if it persists.`,
        503,
        "provider_unavailable",
      );
    case 402:
      reportError(new Error(`upstream account out of balance${suffix}`), {
        where: "provider",
        tags: { provider, status: response.status },
      });
      return new ProviderError(
        isSelfHosted()
          ? `${info.label} reported an insufficient API balance or billing issue.${suffix}`
          : `${info.label} models are temporarily unavailable. Try another model, or contact support if it persists.`,
        503,
        "provider_unavailable",
      );
    case 404:
      return new ProviderError(
        `${info.label} does not recognise this model, or your account has no access to it.${suffix}`,
        404,
        "unknown_model",
      );
    case 429:
      return new ProviderError(
        `Rate limited by ${info.label}. Wait a moment and retry.${suffix}`,
        429,
        "rate_limited",
      );
    default:
      if (response.status >= 500) {
        return new ProviderError(
          `${info.label} is having trouble (HTTP ${response.status}). Try again shortly.${suffix}`,
          response.status,
          "upstream_error",
        );
      }
      return new ProviderError(
        `${info.label} returned HTTP ${response.status}.${suffix}`,
        response.status,
        "provider_error",
      );
  }
}

/**
 * Reads at most a few KB of an error body. The response comes from whatever
 * `*_BASE_URL` points at, so it is not necessarily small or friendly, and the
 * text goes on to be parsed and scanned by the redaction patterns.
 */
async function readBoundedText(response: Response, maxBytes = 8_192): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;

  try {
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    // A truncated or broken error body is still worth reporting without detail.
  } finally {
    await reader.cancel().catch(() => {});
  }

  return text.slice(0, maxBytes);
}

function extractDetail(raw: string): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    const node = parsed?.error ?? parsed;
    const message =
      typeof node === "string"
        ? node
        : node?.message ?? node?.detail ?? parsed?.message ?? "";
    return truncate(String(message ?? ""));
  } catch {
    return truncate(raw);
  }
}

function truncate(value: string, max = 240): string {
  // Redact before truncating: provider error bodies have been observed to echo
  // the submitted key, and this text is shown in the UI and stored in history.
  const clean = redactSecrets(value).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
