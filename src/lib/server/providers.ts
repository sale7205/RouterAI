import { PROVIDERS } from "@/lib/models";
import type { ChatMessage, ModelInfo, ProviderId, StreamEvent } from "@/lib/types";
import { ProviderError, toProviderError } from "./errors";
import { redactSecrets } from "./redact";
import { safeJson, sseEvents } from "./sse";

type Turn = Pick<ChatMessage, "role" | "content">;

export interface StreamParams {
  model: ModelInfo;
  messages: Turn[];
  systemPrompt?: string;
  temperature?: number;
  apiKey: string;
  signal: AbortSignal;
  /**
   * Hard cap on the reply, derived from what the user can pay for. Passing it
   * upstream is what keeps a request's cost bounded rather than open-ended.
   */
  maxOutputTokens: number;
}

export const DEFAULT_MAX_TOKENS = Number(process.env.MAX_OUTPUT_TOKENS ?? 8192);

const BASE_URLS: Record<ProviderId, string> = {
  anthropic: process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com/v1",
  openai: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
  google:
    process.env.GOOGLE_BASE_URL ??
    "https://generativelanguage.googleapis.com/v1beta",
  deepseek: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
  moonshot: process.env.MOONSHOT_BASE_URL ?? "https://api.moonshot.ai/v1",
  xai: process.env.XAI_BASE_URL ?? "https://api.x.ai/v1",
  mistral: process.env.MISTRAL_BASE_URL ?? "https://api.mistral.ai/v1",
};

export function streamCompletion(params: StreamParams): AsyncGenerator<StreamEvent> {
  switch (params.model.provider) {
    case "anthropic":
      return streamAnthropic(params);
    case "google":
      return streamGoogle(params);
    case "openai":
    case "deepseek":
    case "moonshot":
    case "xai":
    case "mistral":
      return streamOpenAICompatible(params);
    default: {
      const exhaustive: never = params.model.provider;
      throw new ProviderError(`Unsupported provider: ${String(exhaustive)}`, 400);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* OpenAI-compatible: OpenAI, DeepSeek, Moonshot (Kimi), xAI (Grok), Mistral   */
/* -------------------------------------------------------------------------- */

interface OpenAIChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  } | null;
  error?: { message?: string };
}

/**
 * Providers that honour `stream_options.include_usage` and return real token
 * counts in the final chunk. Where a provider does not, usage is estimated and
 * the record is flagged.
 */
const STREAM_USAGE_SUPPORT: Record<ProviderId, boolean> = {
  openai: true,
  deepseek: true,
  moonshot: false,
  xai: true,
  mistral: false,
  anthropic: true,
  google: true,
};

async function* streamOpenAICompatible(
  params: StreamParams,
): AsyncGenerator<StreamEvent> {
  const { model, messages, systemPrompt, temperature, apiKey, signal } = params;
  const provider = model.provider;

  const body: Record<string, unknown> = {
    model: model.id,
    stream: true,
    messages: [
      ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ],
  };

  if (STREAM_USAGE_SUPPORT[provider]) {
    body.stream_options = { include_usage: true };
  }

  // GPT-5 and other reasoning models reject `temperature` and renamed the
  // output-token budget, so only send what the selected model accepts.
  if (model.supportsTemperature !== false && typeof temperature === "number") {
    body.temperature = temperature;
  }
  if (provider === "openai" && model.supportsTemperature === false) {
    body.max_completion_tokens = params.maxOutputTokens;
  } else {
    body.max_tokens = params.maxOutputTokens;
  }

  const response = await fetch(`${BASE_URLS[provider]}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    throw await toProviderError(provider, response);
  }

  for await (const event of sseEvents(response.body, signal)) {
    if (event.data === "[DONE]") break;
    const chunk = safeJson<OpenAIChunk>(event.data);
    if (!chunk) continue;
    if (chunk.error?.message) {
      throw new ProviderError(redactSecrets(chunk.error.message), 502, "upstream_error");
    }

    if (chunk.usage) {
      yield {
        type: "usage",
        inputTokens: chunk.usage.prompt_tokens ?? 0,
        outputTokens: chunk.usage.completion_tokens ?? 0,
      };
    }

    const delta = chunk.choices?.[0]?.delta;
    const reasoning = delta?.reasoning_content ?? delta?.reasoning;
    if (reasoning) {
      yield { type: "reasoning", text: reasoning };
    }
    if (delta?.content) {
      yield { type: "delta", text: delta.content };
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Anthropic Messages API                                                      */
/* -------------------------------------------------------------------------- */

interface AnthropicEvent {
  type?: string;
  delta?: { type?: string; text?: string; thinking?: string };
  message?: { usage?: { input_tokens?: number; output_tokens?: number } };
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; type?: string };
}

async function* streamAnthropic(params: StreamParams): AsyncGenerator<StreamEvent> {
  const { model, messages, systemPrompt, temperature, apiKey, signal } = params;

  // Anthropic takes the system prompt as a top-level field, not a message.
  const turns = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));

  const body: Record<string, unknown> = {
    model: model.id,
    max_tokens: params.maxOutputTokens,
    stream: true,
    messages: turns,
  };
  if (systemPrompt) body.system = systemPrompt;
  if (typeof temperature === "number") body.temperature = temperature;

  const response = await fetch(`${BASE_URLS.anthropic}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    throw await toProviderError("anthropic", response);
  }

  // Anthropic reports input tokens up front and output tokens as it goes.
  let inputTokens = 0;
  let outputTokens = 0;

  for await (const event of sseEvents(response.body, signal)) {
    const chunk = safeJson<AnthropicEvent>(event.data);
    if (!chunk) continue;

    if (chunk.type === "message_start" && chunk.message?.usage) {
      inputTokens = chunk.message.usage.input_tokens ?? 0;
      outputTokens = chunk.message.usage.output_tokens ?? 0;
    }
    if (chunk.type === "message_delta" && chunk.usage) {
      outputTokens = chunk.usage.output_tokens ?? outputTokens;
    }

    if (chunk.type === "error") {
      throw new ProviderError(
        redactSecrets(chunk.error?.message ?? "Anthropic stream error."),
        502,
        chunk.error?.type ?? "upstream_error",
      );
    }
    if (chunk.type === "content_block_delta") {
      if (chunk.delta?.type === "thinking_delta" && chunk.delta.thinking) {
        yield { type: "reasoning", text: chunk.delta.thinking };
      } else if (chunk.delta?.text) {
        yield { type: "delta", text: chunk.delta.text };
      }
    }
    if (chunk.type === "message_stop") break;
  }

  if (inputTokens || outputTokens) {
    yield { type: "usage", inputTokens, outputTokens };
  }
}

/* -------------------------------------------------------------------------- */
/* Google Gemini (Generative Language API)                                     */
/* -------------------------------------------------------------------------- */

interface GeminiChunk {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

async function* streamGoogle(params: StreamParams): AsyncGenerator<StreamEvent> {
  const { model, messages, systemPrompt, temperature, apiKey, signal } = params;

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      maxOutputTokens: params.maxOutputTokens,
      ...(typeof temperature === "number" ? { temperature } : {}),
    },
  };
  if (systemPrompt) {
    body.systemInstruction = { parts: [{ text: systemPrompt }] };
  }

  const url = `${BASE_URLS.google}/models/${encodeURIComponent(
    model.id,
  )}:streamGenerateContent?alt=sse`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Header auth keeps the key out of the request URL and server logs.
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    throw await toProviderError("google", response);
  }

  let sawText = false;
  let blockReason: string | undefined;
  let inputTokens = 0;
  let outputTokens = 0;

  for await (const event of sseEvents(response.body, signal)) {
    const chunk = safeJson<GeminiChunk>(event.data);
    if (!chunk) continue;
    if (chunk.error?.message) {
      throw new ProviderError(redactSecrets(chunk.error.message), 502, "upstream_error");
    }

    if (chunk.usageMetadata) {
      inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens;
      outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
    }

    blockReason ??= chunk.promptFeedback?.blockReason;
    const finish = chunk.candidates?.[0]?.finishReason;
    if (finish && finish !== "STOP" && finish !== "MAX_TOKENS") {
      blockReason ??= finish;
    }

    for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
      if (part.thought && part.text) {
        yield { type: "reasoning", text: part.text };
      } else if (part.text) {
        sawText = true;
        yield { type: "delta", text: part.text };
      }
    }
  }

  if (!sawText && blockReason) {
    throw new ProviderError(
      `Gemini returned no content (reason: ${blockReason}).`,
      400,
      "content_blocked",
    );
  }

  if (inputTokens || outputTokens) {
    yield { type: "usage", inputTokens, outputTokens };
  }
}

export { PROVIDERS };
