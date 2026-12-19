import { usdToMicros } from "./money";
import type { ModelRate } from "./rate-card";

/**
 * Plans live in code, not the database: a price change is a deploy, and every
 * historical subscription keeps pointing at an id rather than a copied number.
 *
 * Each plan includes an allowance of *retail* model usage. Because retail is
 * upstream cost × RETAIL_MARGIN, an allowance whose retail value equals the
 * plan price still leaves margin even if a subscriber spends every cent of it —
 * and most never do. See `npm run pricing` for the computed margins.
 */
export interface Plan {
  id: string;
  name: string;
  /** Monthly price. Free plans are 0. */
  priceMicroUsd: number;
  /** Retail value of model usage included each month. */
  allowanceMicroUsd: number;
  /** Which models the plan may use. */
  tiers: Array<ModelRate["tier"]>;
  /** Requests per day, as an abuse brake rather than a product limit. */
  dailyRequestLimit: number;
  /** Chat requests per minute. */
  requestsPerMinute: number;
  /** Can buy top-up packs when the allowance runs out. */
  canTopUp: boolean;
  tagline: string;
  highlights: string[];
  /** Set from the Stripe dashboard; free plan has none. */
  stripePriceEnvVar?: string;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    priceMicroUsd: 0,
    allowanceMicroUsd: usdToMicros(0.5),
    tiers: ["economy"],
    dailyRequestLimit: 30,
    requestsPerMinute: 5,
    canTopUp: false,
    tagline: "Try every fast model, no card required.",
    highlights: [
      "$0.50 of model usage each month",
      "Fast models: Haiku 5.5, GPT-6 Luna, Gemini Flash, DeepSeek Flash",
      "30 messages a day",
      "Encrypted chat history on every device",
    ],
  },
  {
    id: "starter",
    name: "Starter",
    priceMicroUsd: usdToMicros(9),
    allowanceMicroUsd: usdToMicros(9),
    tiers: ["economy", "standard"],
    dailyRequestLimit: 500,
    requestsPerMinute: 20,
    canTopUp: true,
    tagline: "For everyday work across the mainstream models.",
    highlights: [
      "$9 of model usage each month",
      "Adds Sonnet 5.5, GPT-6.2 Sol, DeepSeek V4 Pro, Grok, Kimi, Mistral",
      "500 messages a day",
      "Top up any time if you run out",
    ],
    stripePriceEnvVar: "STRIPE_PRICE_STARTER",
  },
  {
    id: "pro",
    name: "Pro",
    priceMicroUsd: usdToMicros(29),
    allowanceMicroUsd: usdToMicros(32),
    tiers: ["economy", "standard", "premium"],
    dailyRequestLimit: 2_000,
    requestsPerMinute: 40,
    canTopUp: true,
    tagline: "Every model, including the frontier ones.",
    highlights: [
      "$32 of model usage each month",
      "Everything, including Opus 5.5, GPT-6.3 Astra and Gemini 4 Carbon",
      "2,000 messages a day",
      "Priority support",
    ],
    stripePriceEnvVar: "STRIPE_PRICE_PRO",
  },
  {
    id: "max",
    name: "Max",
    priceMicroUsd: usdToMicros(99),
    allowanceMicroUsd: usdToMicros(120),
    tiers: ["economy", "standard", "premium"],
    dailyRequestLimit: 10_000,
    requestsPerMinute: 90,
    canTopUp: true,
    tagline: "Heavy daily use on the best models available.",
    highlights: [
      "$120 of model usage each month",
      "Every model, highest rate limits",
      "10,000 messages a day",
      "Priority support",
    ],
    stripePriceEnvVar: "STRIPE_PRICE_MAX",
  },
];

export const DEFAULT_PLAN_ID = "free";

export function getPlan(planId: string | null | undefined): Plan {
  return PLANS.find((plan) => plan.id === planId) ?? PLANS[0];
}

export function paidPlans(): Plan[] {
  return PLANS.filter((plan) => plan.priceMicroUsd > 0);
}

/** The Stripe price id for a plan, or null when it is not configured. */
export function stripePriceIdFor(plan: Plan): string | null {
  if (!plan.stripePriceEnvVar) return null;
  const value = process.env[plan.stripePriceEnvVar]?.trim();
  return value ? value : null;
}

export function planForStripePrice(priceId: string): Plan | null {
  return (
    PLANS.find((plan) => {
      const configured = stripePriceIdFor(plan);
      return Boolean(configured && configured === priceId);
    }) ?? null
  );
}

/** One-off packs, for subscribers who burn through an allowance mid-month. */
export interface TopUpPack {
  id: string;
  name: string;
  priceMicroUsd: number;
  /** Retail usage the pack adds. Bigger packs give slightly more per dollar. */
  creditMicroUsd: number;
}

export const TOP_UP_PACKS: TopUpPack[] = [
  { id: "topup_10", name: "$10 top-up", priceMicroUsd: usdToMicros(10), creditMicroUsd: usdToMicros(10) },
  { id: "topup_25", name: "$25 top-up", priceMicroUsd: usdToMicros(25), creditMicroUsd: usdToMicros(26.5) },
  { id: "topup_50", name: "$50 top-up", priceMicroUsd: usdToMicros(50), creditMicroUsd: usdToMicros(55) },
];

export function getTopUpPack(id: string): TopUpPack | null {
  return TOP_UP_PACKS.find((pack) => pack.id === id) ?? null;
}
