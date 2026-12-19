import { modelTier } from "./billing/rate-card";
import type { ModelInfo, ProviderId, ProviderInfo } from "./types";

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    id: "anthropic",
    label: "Anthropic Claude",
    envVar: "ANTHROPIC_API_KEY",
    consoleUrl: "https://console.anthropic.com/settings/keys",
    keyPrefixHint: "sk-ant-...",
    accent: "#d97757",
    docsHint: "Messages API, streamed with server-sent events.",
  },
  openai: {
    id: "openai",
    label: "OpenAI ChatGPT",
    envVar: "OPENAI_API_KEY",
    consoleUrl: "https://platform.openai.com/api-keys",
    keyPrefixHint: "sk-...",
    accent: "#10a37f",
    docsHint: "Chat Completions API, streamed with server-sent events.",
  },
  google: {
    id: "google",
    label: "Google Gemini",
    envVar: "GOOGLE_API_KEY",
    consoleUrl: "https://aistudio.google.com/app/apikey",
    keyPrefixHint: "AIza...",
    accent: "#4285f4",
    docsHint: "Generative Language API, streamGenerateContent.",
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    envVar: "DEEPSEEK_API_KEY",
    consoleUrl: "https://platform.deepseek.com/api_keys",
    keyPrefixHint: "sk-...",
    accent: "#4d6bfe",
    docsHint: "OpenAI-compatible endpoint at api.deepseek.com.",
  },
  moonshot: {
    id: "moonshot",
    label: "Moonshot Kimi",
    envVar: "MOONSHOT_API_KEY",
    consoleUrl: "https://platform.moonshot.ai/console/api-keys",
    keyPrefixHint: "sk-...",
    accent: "#8b5cf6",
    docsHint:
      "OpenAI-compatible endpoint. Set MOONSHOT_BASE_URL to api.moonshot.cn for the China platform.",
  },
  xai: {
    id: "xai",
    label: "xAI Grok",
    envVar: "XAI_API_KEY",
    consoleUrl: "https://console.x.ai/",
    keyPrefixHint: "xai-...",
    accent: "#e11d48",
    docsHint: "OpenAI-compatible endpoint at api.x.ai.",
  },
  mistral: {
    id: "mistral",
    label: "Mistral",
    envVar: "MISTRAL_API_KEY",
    consoleUrl: "https://console.mistral.ai/api-keys",
    keyPrefixHint: "...",
    accent: "#f59e0b",
    docsHint: "OpenAI-compatible endpoint at api.mistral.ai.",
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export const MODELS: ModelInfo[] = [
  // --- Anthropic ---
  {
    id: "claude-opus-5-5",
    gatewayId: "anthropic/claude-opus-5.5",
    label: "Claude Opus 5.5",
    provider: "anthropic",
    description: "Anthropic's frontier model for complex reasoning and agentic coding.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },
  {
    id: "claude-sonnet-5-5",
    gatewayId: "anthropic/claude-sonnet-5.5",
    label: "Claude Sonnet 5.5",
    provider: "anthropic",
    description: "Balanced speed and intelligence for everyday coding and writing.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "claude-haiku-5-5",
    gatewayId: "anthropic/claude-haiku-5.5",
    label: "Claude Haiku 5.5",
    provider: "anthropic",
    description: "Ultra-fast and low-cost for quick, high-volume tasks.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "claude-fable-5-2",
    gatewayId: "anthropic/claude-fable-5.2",
    label: "Claude Fable 5.2",
    provider: "anthropic",
    description: "Heavy-duty flagship for demanding long-horizon research and reasoning.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },

  // --- OpenAI ---
  {
    id: "gpt-6.3-astra",
    gatewayId: "openai/gpt-6.3-astra",
    label: "GPT-6.3 Astra",
    provider: "openai",
    description: "OpenAI's flagship deep-reasoning model for the hardest technical work.",
    contextLabel: "1M",
    supportsTemperature: false,
    exposesReasoning: true,
  },
  {
    id: "gpt-6.2-sol",
    gatewayId: "openai/gpt-6.2-sol",
    label: "GPT-6.2 Sol",
    provider: "openai",
    description: "Balanced workhorse with near-frontier coding and reasoning at lower cost.",
    contextLabel: "1M",
    supportsTemperature: false,
    exposesReasoning: true,
  },
  {
    id: "gpt-6.1-terra",
    gatewayId: "openai/gpt-6.1-terra",
    label: "GPT-6.1 Terra",
    provider: "openai",
    description: "Fast, capable model built for visual reasoning and structured workflows.",
    contextLabel: "1M",
    supportsTemperature: false,
  },
  {
    id: "gpt-6-luna",
    gatewayId: "openai/gpt-6-luna",
    label: "GPT-6 Luna",
    provider: "openai",
    description: "Ultra-efficient model for instant replies and high-volume chat.",
    contextLabel: "1M",
    supportsTemperature: false,
  },
  {
    id: "gpt-5",
    gatewayId: "openai/gpt-5",
    label: "GPT-5",
    provider: "openai",
    description: "Previous-generation OpenAI reasoning flagship.",
    contextLabel: "400K",
    supportsTemperature: false,
  },
  {
    id: "gpt-5-mini",
    gatewayId: "openai/gpt-5-mini",
    label: "GPT-5 mini",
    provider: "openai",
    description: "Cheaper, faster sibling of GPT-5.",
    contextLabel: "400K",
    supportsTemperature: false,
  },

  // --- Google Gemini ---
  {
    id: "gemini-4-carbon",
    gatewayId: "google/gemini-4-carbon",
    label: "Gemini 4 Carbon",
    provider: "google",
    description: "Google's top frontier model for deep reasoning and long-context analysis.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },
  {
    id: "gemini-4-neon",
    gatewayId: "google/gemini-4-neon",
    label: "Gemini 4 Neon",
    provider: "google",
    description: "High-performance reasoning model for coding, math, and complex agents.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },
  {
    id: "gemini-4-hydrogen",
    gatewayId: "google/gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    provider: "google",
    description: "Fast, well-rounded Gemini 4 tier for everyday development.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "gemini-3.8-flash",
    gatewayId: "google/gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    provider: "google",
    description: "Core low-latency workhorse with a 1M-token context window.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "gemini-2.5-pro",
    gatewayId: "google/gemini-2.5-pro",
    label: "Gemini 2.5 Pro",
    provider: "google",
    description: "Proven long-context model for analysis and code review.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },
  {
    id: "gemini-2.5-flash",
    gatewayId: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    provider: "google",
    description: "Budget-friendly fast model with 1M context.",
    contextLabel: "1M",
    supportsTemperature: true,
  },

  // --- DeepSeek ---
  {
    id: "deepseek-v4-pro",
    gatewayId: "deepseek/deepseek-v4-pro",
    label: "DeepSeek V4 Pro",
    provider: "deepseek",
    description: "DeepSeek's flagship 1M-context reasoning and coding model.",
    contextLabel: "1M",
    supportsTemperature: true,
    exposesReasoning: true,
  },
  {
    id: "deepseek-flash",
    gatewayId: "deepseek/deepseek-v4.1-flash",
    label: "DeepSeek V4.1 Flash",
    provider: "deepseek",
    description: "High-speed, ultra-low-cost DeepSeek V4 model with 1M context.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "deepseek-chat",
    gatewayId: "deepseek/deepseek-v3.2",
    label: "DeepSeek V3.2",
    provider: "deepseek",
    description: "Classic open-weight general chat model at very low cost.",
    contextLabel: "128K",
    supportsTemperature: true,
  },
  {
    id: "deepseek-reasoner",
    gatewayId: "deepseek/deepseek-v3.2-thinking",
    label: "DeepSeek V3.2 Thinking",
    provider: "deepseek",
    description: "Reasoning model that streams its chain of thought.",
    contextLabel: "128K",
    supportsTemperature: false,
    exposesReasoning: true,
  },

  // --- Moonshot / Kimi ---
  {
    id: "kimi-k3.1-pro",
    gatewayId: "moonshotai/kimi-k3.1-pro",
    label: "Kimi K3.1 Pro",
    provider: "moonshot",
    description: "Moonshot's flagship 1M-context reasoning and agentic model.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "kimi-k2.7-code",
    gatewayId: "moonshotai/kimi-k2.7-code",
    label: "Kimi K2.7 Code",
    provider: "moonshot",
    description: "Coding-focused mixture-of-experts model.",
    contextLabel: "256K",
    supportsTemperature: true,
  },
  {
    id: "kimi-latest",
    gatewayId: "moonshotai/kimi-k2.6",
    label: "Kimi K2.6",
    provider: "moonshot",
    description: "Fast general-purpose Kimi chat model.",
    contextLabel: "256K",
    supportsTemperature: true,
  },

  // --- xAI Grok ---
  {
    id: "grok-4.7",
    gatewayId: "spacexai/grok-4.7",
    label: "Grok 4.7",
    provider: "xai",
    description: "xAI's flagship model for coding, analysis, and agentic tasks.",
    contextLabel: "500K",
    supportsTemperature: true,
  },
  {
    id: "grok-4.20-reasoning",
    gatewayId: "spacexai/grok-4.20-reasoning",
    label: "Grok 4.20 Reasoning",
    provider: "xai",
    description: "Massive 2M-context reasoning model from xAI.",
    contextLabel: "2M",
    supportsTemperature: true,
    exposesReasoning: true,
  },

  // --- Mistral ---
  {
    id: "mistral-large-4",
    gatewayId: "mistral/mistral-large-4",
    label: "Mistral Large 4",
    provider: "mistral",
    description: "Mistral's flagship multilingual and coding model.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "mistral-5-flash",
    gatewayId: "mistral/mistral-5-flash",
    label: "Mistral 5 Flash",
    provider: "mistral",
    description: "Fast, cost-effective model with 1M context.",
    contextLabel: "1M",
    supportsTemperature: true,
  },
  {
    id: "codestral-latest",
    gatewayId: "mistral/codestral",
    label: "Codestral",
    provider: "mistral",
    description: "Specialised code generation and refactoring model.",
    contextLabel: "128K",
    supportsTemperature: true,
  },
];

export const DEFAULT_MODEL_ID = "claude-sonnet-5-5";

export function getModel(modelId: string): ModelInfo | undefined {
  return MODELS.find((m) => m.id === modelId);
}

export function getModelOrDefault(modelId: string): ModelInfo {
  return getModel(modelId) ?? getModel(DEFAULT_MODEL_ID) ?? MODELS[0];
}

export function modelsByProvider(): Array<{
  provider: ProviderInfo;
  models: ModelInfo[];
}> {
  return PROVIDER_IDS.map((id) => ({
    provider: PROVIDERS[id],
    models: MODELS.filter((m) => m.provider === id),
  }));
}

/** Billing tier for a model, used to show what a plan includes. */
export function tierOf(modelId: string): string {
  return modelTier(modelId);
}

/** True when the given plan tiers cover this model. */
export function planCoversModel(tiers: string[], modelId: string): boolean {
  return tiers.includes(modelTier(modelId));
}

/**
 * Preferred starting models, best first. A plan starts new chats on the first
 * one it covers, so a Free account never opens on a model it cannot use.
 */
const DEFAULT_PREFERENCE = [
  DEFAULT_MODEL_ID,
  "gpt-6.2-sol",
  "gemini-4-neon",
  "deepseek-v4-pro",
  "claude-haiku-5-5",
  "gpt-6-luna",
  "gemini-3.8-flash",
  "deepseek-flash",
];

export function defaultModelForTiers(tiers: string[]): string {
  const preferred = DEFAULT_PREFERENCE.find(
    (id) => getModel(id) && planCoversModel(tiers, id),
  );
  if (preferred) return preferred;
  return MODELS.find((model) => planCoversModel(tiers, model.id))?.id ?? DEFAULT_MODEL_ID;
}

/**
 * Picks the best starting model among providers that actually have an API key
 * configured (used in self-hosted .env mode so a fresh clone immediately lands
 * on a working agent).
 */
export function defaultModelForProviders(configured: ProviderId[]): string {
  if (configured.length === 0) return DEFAULT_MODEL_ID;
  const set = new Set(configured);
  const preferred = DEFAULT_PREFERENCE.find((id) => {
    const model = getModel(id);
    return model && set.has(model.provider);
  });
  if (preferred) return preferred;
  return MODELS.find((m) => set.has(m.provider))?.id ?? DEFAULT_MODEL_ID;
}
