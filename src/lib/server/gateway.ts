import { getVercelOidcToken } from "@vercel/oidc";
import { PROVIDERS, PROVIDER_IDS } from "@/lib/models";
import type { ChatMessage, ModelInfo, StreamEvent } from "@/lib/types";
import { ProviderError } from "./errors";
import { reportError } from "./monitoring";
import { redactSecrets } from "./redact";
import { safeJson, sseEvents } from "./sse";

/**
 * Vercel AI Gateway: one endpoint and one credential for every provider.
 *
 * Credentials, in order:
 *   1. AI_GATEWAY_API_KEY — works anywhere (local, CI, another host).
 *   2. The deployment's Vercel OIDC token — automatic on Vercel, nothing to
 *      configure. It rotates within the hour, so it is fetched per request.
 *
 * The gateway charges provider list price with no markup, so the rate card can
 * be checked against its public catalog (`npm run models:check`).
 */

export const GATEWAY_BASE_URL =
  process.env.AI_GATEWAY_BASE_URL?.trim().replace(/\/$/, "") || "https://ai-gateway.vercel.sh/v1";

type Turn = Pick<ChatMessage, "role" | "content">;

/**
 * Which way model traffic goes. MODEL_ACCESS=direct|gateway forces a choice;
 * otherwise the gateway is used when it has a credential available.
 */
export function gatewayEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = env.MODEL_ACCESS?.trim().toLowerCase();
  if (mode === "direct") return false;
  if (mode === "gateway") return true;
  if (env.AI_GATEWAY_API_KEY?.trim() || env.VERCEL_OIDC_TOKEN?.trim()) return true;
  if (env.VERCEL === "1") {
    const hasDirectKey = PROVIDER_IDS.some((id) => Boolean(env[PROVIDERS[id].envVar]?.trim()));
    return !hasDirectKey;
  }
  return false;
}

/** The bearer credential for this request, or a user-safe outage error. */
export async function gatewayCredential(): Promise<string> {
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  if (key) return key;
  try {
    return await getVercelOidcToken();
  } catch (error) {
    reportError(error, { where: "gateway:credential" });
    throw new ProviderError(
      "Models are temporarily unavailable. Try again shortly, or contact support if it persists.",
      503,
      "provider_unavailable",
    );
  }
}

export interface GatewayStreamParams {
  model: ModelInfo;
  messages: Turn[];
  systemPrompt?: string;
  temperature?: number;
  credential: string;
  signal: AbortSignal;
  maxOutputTokens: number;
  /** Opaque per-user id so the gateway and providers can isolate abuse. */
  endUserId?: string;
}

interface GatewayChunk {
  choices?: Array<{
    delta?: { content?: string | null; reasoning?: string | null };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

export async function* streamGateway(params: GatewayStreamParams): AsyncGenerator<StreamEvent> {
  const { model, messages, systemPrompt, temperature, credential, signal } = params;
  if (!model.gatewayId) {
    throw new ProviderError(`${model.label} is not available right now.`, 503, "provider_unavailable");
  }

  const body: Record<string, unknown> = {
    model: model.gatewayId,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: params.maxOutputTokens,
    messages: [
      ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ],
  };
  if (model.supportsTemperature !== false && typeof temperature === "number") {
    body.temperature = temperature;
  }
  if (params.endUserId) body.user = params.endUserId;

  const response = await fetch(`${GATEWAY_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${credential}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    throw await gatewayError(model, response);
  }

  for await (const event of sseEvents(response.body, signal)) {
    if (event.data === "[DONE]") break;
    const chunk = safeJson<GatewayChunk>(event.data);
    if (!chunk) continue;
    if (chunk.error?.message) {
      throw new ProviderError(redactSecrets(chunk.error.message).slice(0, 240), 502, "upstream_error");
    }

    if (chunk.usage) {
      yield {
        type: "usage",
        inputTokens: chunk.usage.prompt_tokens ?? 0,
        outputTokens: chunk.usage.completion_tokens ?? 0,
      };
    }

    const delta = chunk.choices?.[0]?.delta;
    if (delta?.reasoning) yield { type: "reasoning", text: delta.reasoning };
    if (delta?.content) yield { type: "delta", text: delta.content };
  }
}

const UNAVAILABLE =
  "Models are temporarily unavailable. Try another model, or contact support if it persists.";

/**
 * Maps a gateway failure to something a subscriber can read. Problems with
 * our own account (credentials, credits, budgets) are an outage to the user
 * and an alert to the operator.
 */
async function gatewayError(model: ModelInfo, response: Response): Promise<ProviderError> {
  const raw = (await response.text().catch(() => "")).slice(0, 4_096);
  let detail = "";
  let type = "";
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; type?: string } };
    detail = parsed.error?.message ?? "";
    type = parsed.error?.type ?? "";
  } catch {
    detail = raw;
  }
  detail = redactSecrets(detail).slice(0, 240);

  const operatorProblem =
    response.status === 401 ||
    response.status === 402 ||
    (response.status === 403 && !/allowlist|restricted/i.test(detail));
  if (operatorProblem) {
    reportError(new Error(`AI Gateway refused the request: ${detail || response.status}`), {
      where: "gateway",
      tags: { status: response.status, type, model: model.gatewayId },
    });
    return new ProviderError(UNAVAILABLE, 503, "provider_unavailable");
  }

  if (response.status === 404) {
    reportError(new Error(`AI Gateway does not know ${model.gatewayId}`), { where: "gateway" });
    return new ProviderError(`${model.label} is not available right now.`, 503, "provider_unavailable");
  }
  if (response.status === 429) {
    return new ProviderError("The model is busy right now. Wait a moment and retry.", 429, "rate_limited");
  }
  if (response.status >= 500) {
    return new ProviderError(
      `${model.label} is having trouble (HTTP ${response.status}). Try again shortly.`,
      response.status,
      "upstream_error",
    );
  }
  return new ProviderError(
    detail ? `${model.label}: ${detail}` : `${model.label} returned HTTP ${response.status}.`,
    response.status,
    "provider_error",
  );
}
