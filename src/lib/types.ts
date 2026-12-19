export type ProviderId =
  | "anthropic"
  | "openai"
  | "google"
  | "deepseek"
  | "moonshot"
  | "xai"
  | "mistral";

export type Role = "user" | "assistant" | "system";

export interface MessageUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  /** Chain-of-thought text, when a reasoning model exposes it (e.g. deepseek-v4-pro). */
  reasoning?: string;
  /** Model that produced an assistant message, for per-message attribution. */
  modelId?: string;
  /** Token usage and estimated API cost for an assistant reply. */
  usage?: MessageUsage;
  createdAt: number;
  error?: string;
}

export interface Chat {
  id: string;
  title: string;
  messages: ChatMessage[];
  /** Model selected for this conversation; can be switched mid-chat. */
  modelId: string;
  systemPrompt?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ModelInfo {
  /** The provider's own model id, used when calling the provider directly. */
  id: string;
  /** The same model's id on Vercel AI Gateway (`creator/model`). */
  gatewayId?: string;
  label: string;
  provider: ProviderId;
  description: string;
  /** Rough context window, for display only. */
  contextLabel: string;
  /** Reasoning models that reject a custom temperature. */
  supportsTemperature?: boolean;
  /** Streams a separate chain-of-thought channel. */
  exposesReasoning?: boolean;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** Environment variable read on the server. */
  envVar: string;
  /** Where the user gets a key. */
  consoleUrl: string;
  keyPrefixHint: string;
  accent: string;
  docsHint: string;
}

/** Token counts for one completed request, used for billing. */
export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  /** True when the provider reported nothing and we estimated. */
  estimated: boolean;
}

/** Server -> client stream protocol (newline-delimited JSON). */
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | { type: "error"; message: string; code?: string }
  | {
      type: "done";
      costUsd?: number;
      remainingUsd?: number;
      inputTokens?: number;
      outputTokens?: number;
    };

export interface ChatRequestBody {
  modelId: string;
  messages: Array<Pick<ChatMessage, "role" | "content">>;
  systemPrompt?: string;
  temperature?: number;
}

/** What /api/me returns for the signed-in user. */
export interface AccountSummary {
  user: { id: string; email: string; name: string | null; imageUrl: string | null };
  plan: { id: string; name: string; tiers: string[]; canTopUp: boolean };
  usage: {
    allowanceUsd: number;
    spentUsd: number;
    balanceUsd: number;
    remainingUsd: number;
    periodEnd: string;
    requestsToday: number;
    dailyRequestLimit: number;
  };
}

/** Which providers the server already has a key for. */
export type ProviderKeyStatus = Record<ProviderId, boolean>;
