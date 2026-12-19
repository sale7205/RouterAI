/**
 * All money in this app is an integer count of micro-USD (1 USD = 1_000_000).
 *
 * Model pricing is quoted per million tokens and often runs to fractions of a
 * cent per request, so cents are too coarse and floats accumulate error across
 * thousands of small charges. Integers at 1e-6 hold both ends comfortably.
 */
export const MICROS_PER_USD = 1_000_000;

export function usdToMicros(usd: number): number {
  return Math.round(usd * MICROS_PER_USD);
}

export function microsToUsd(micros: number): number {
  return micros / MICROS_PER_USD;
}

/** "$12.34" — for totals and plan prices. */
export function formatUsd(micros: number): string {
  return `$${(micros / MICROS_PER_USD).toFixed(2)}`;
}

/**
 * Small amounts need more precision than two decimals: a single cheap reply can
 * cost $0.0004, and showing "$0.00" for it reads like a bug.
 */
export function formatUsdPrecise(micros: number): string {
  const usd = micros / MICROS_PER_USD;
  if (usd === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

/** Stripe takes amounts in cents. */
export function microsToStripeAmount(micros: number): number {
  return Math.round(micros / 10_000);
}
