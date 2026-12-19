import { usdToMicros } from "./money";

/**
 * What each model costs upstream, quoted per 1M tokens in USD.
 *
 * ────────────────────────────────────────────────────────────────────────
 *  VERIFY THESE BEFORE YOU CHARGE ANYONE.
 *
 *  Last checked against Vercel AI Gateway's public catalog (which charges
 *  provider list price with no markup) on 2026-12-20. `npm run models:check`
 *  compares this table with the live catalog and lists anything that moved.
 *
 *  Provider list prices change, and every figure below is a starting point
 *  rather than a quote. Check each provider's pricing page, update this file,
 *  and re-run `npm run pricing` to see the retail rates and plan margins it
 *  produces. Everything downstream — per-message cost estimates, SaaS quota
 *  metering, and the pricing page — is computed from this table.
 * ────────────────────────────────────────────────────────────────────────
 */
export interface ModelRate {
  /** Upstream cost per 1M input tokens, USD. */
  inputUsdPerMillion: number;
  /** Upstream cost per 1M output tokens, USD. */
  outputUsdPerMillion: number;
  /** Cheapest models stay available on the free plan (in SaaS mode). */
  tier: "economy" | "standard" | "premium";
}

export const MODEL_RATES: Record<string, ModelRate> = {
  // Anthropic
  "claude-opus-5-5": { inputUsdPerMillion: 4, outputUsdPerMillion: 20, tier: "premium" },
  "claude-sonnet-5-5": { inputUsdPerMillion: 2, outputUsdPerMillion: 10, tier: "standard" },
  "claude-haiku-5-5": { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5, tier: "economy" },
  "claude-fable-5-2": { inputUsdPerMillion: 8, outputUsdPerMillion: 40, tier: "premium" },

  // OpenAI
  "gpt-6.3-astra": { inputUsdPerMillion: 8, outputUsdPerMillion: 40, tier: "premium" },
  "gpt-6.2-sol": { inputUsdPerMillion: 2, outputUsdPerMillion: 10, tier: "standard" },
  "gpt-6.1-terra": { inputUsdPerMillion: 1, outputUsdPerMillion: 5, tier: "standard" },
  "gpt-6-luna": { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5, tier: "economy" },
  "gpt-5": { inputUsdPerMillion: 1.25, outputUsdPerMillion: 10, tier: "premium" },
  "gpt-5-mini": { inputUsdPerMillion: 0.25, outputUsdPerMillion: 2, tier: "economy" },

  // Google Gemini
  "gemini-4-carbon": { inputUsdPerMillion: 4, outputUsdPerMillion: 20, tier: "premium" },
  "gemini-4-neon": { inputUsdPerMillion: 3, outputUsdPerMillion: 15, tier: "premium" },
  "gemini-4-hydrogen": { inputUsdPerMillion: 1.5, outputUsdPerMillion: 7.5, tier: "standard" },
  "gemini-3.8-flash": { inputUsdPerMillion: 0.75, outputUsdPerMillion: 3.75, tier: "economy" },
  "gemini-2.5-pro": { inputUsdPerMillion: 1.25, outputUsdPerMillion: 10, tier: "premium" },
  "gemini-2.5-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5, tier: "economy" },

  // DeepSeek
  "deepseek-v4-pro": { inputUsdPerMillion: 1.32, outputUsdPerMillion: 3.96, tier: "standard" },
  "deepseek-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 1.2, tier: "economy" },
  "deepseek-chat": { inputUsdPerMillion: 0.62, outputUsdPerMillion: 1.85, tier: "economy" },
  "deepseek-reasoner": { inputUsdPerMillion: 0.62, outputUsdPerMillion: 1.85, tier: "standard" },

  // Moonshot Kimi
  "kimi-k3.1-pro": { inputUsdPerMillion: 2, outputUsdPerMillion: 10, tier: "standard" },
  "kimi-k2.7-code": { inputUsdPerMillion: 0.95, outputUsdPerMillion: 4, tier: "standard" },
  "kimi-latest": { inputUsdPerMillion: 0.95, outputUsdPerMillion: 4, tier: "standard" },

  // xAI Grok
  "grok-4.7": { inputUsdPerMillion: 2, outputUsdPerMillion: 6, tier: "standard" },
  "grok-4.20-reasoning": { inputUsdPerMillion: 1.25, outputUsdPerMillion: 2.5, tier: "standard" },

  // Mistral
  "mistral-large-4": { inputUsdPerMillion: 0.7, outputUsdPerMillion: 2.1, tier: "standard" },
  "mistral-5-flash": { inputUsdPerMillion: 0.21, outputUsdPerMillion: 0.6, tier: "economy" },
  "codestral-latest": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 0.9, tier: "economy" },
};

/**
 * Retail = upstream cost × this (used in multi-user SaaS mode).
 * Covers gross margin, payment fees, failed requests, and estimation drift.
 */
export const RETAIL_MARGIN = Number(process.env.RETAIL_MARGIN ?? 1.8);

/** Charged when a provider gives us no usage numbers and an estimate is off. */
export const MIN_CHARGE_MICRO_USD = 1;

export interface Charge {
  costMicroUsd: number;
  chargedMicroUsd: number;
}

/** Upstream cost and retail charge for one completed request. */
export function priceRequest(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): Charge {
  const rate = MODEL_RATES[modelId];
  if (!rate) {
    // An unpriced model must not be free: fall back to the most expensive
    // rate in the table so a catalogue entry added without a price cannot be
    // farmed for free usage.
    const worst = Object.values(MODEL_RATES).reduce((a, b) =>
      b.outputUsdPerMillion > a.outputUsdPerMillion ? b : a,
    );
    return priceWith(worst, inputTokens, outputTokens);
  }
  return priceWith(rate, inputTokens, outputTokens);
}

function priceWith(rate: ModelRate, inputTokens: number, outputTokens: number): Charge {
  const costUsd =
    (inputTokens / 1_000_000) * rate.inputUsdPerMillion +
    (outputTokens / 1_000_000) * rate.outputUsdPerMillion;

  const costMicroUsd = Math.max(0, Math.round(costUsd * 1_000_000));
  const chargedMicroUsd = Math.max(
    MIN_CHARGE_MICRO_USD,
    Math.round(costMicroUsd * RETAIL_MARGIN),
  );
  return { costMicroUsd, chargedMicroUsd };
}

/** Retail price per 1M tokens, for the public rate card. */
export function retailRate(modelId: string): {
  inputMicroUsdPerMillion: number;
  outputMicroUsdPerMillion: number;
  tier: ModelRate["tier"];
} | null {
  const rate = MODEL_RATES[modelId];
  if (!rate) return null;
  return {
    inputMicroUsdPerMillion: usdToMicros(rate.inputUsdPerMillion * RETAIL_MARGIN),
    outputMicroUsdPerMillion: usdToMicros(rate.outputUsdPerMillion * RETAIL_MARGIN),
    tier: rate.tier,
  };
}

export function modelTier(modelId: string): ModelRate["tier"] {
  return MODEL_RATES[modelId]?.tier ?? "premium";
}

/** Catalogue entries with no price, for the startup sanity check. */
export function unpricedModels(catalogue: Array<{ id: string }>): string[] {
  return catalogue.filter((model) => !MODEL_RATES[model.id]).map((m) => m.id);
}
