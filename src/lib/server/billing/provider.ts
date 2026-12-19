import { paddleConfigured } from "./paddle";
import { stripeConfigured } from "./stripe";

/**
 * Which payment provider takes money. BILLING_PROVIDER=paddle|stripe chooses
 * explicitly; otherwise Paddle wins when configured (handles global tax as
 * merchant of record), then Stripe.
 */
export type BillingProvider = "paddle" | "stripe";

export function billingProvider(env: NodeJS.ProcessEnv = process.env): BillingProvider | null {
  const chosen = env.BILLING_PROVIDER?.trim().toLowerCase();
  if (chosen === "paddle") return paddleConfigured(env) ? "paddle" : null;
  if (chosen === "stripe") return env.STRIPE_SECRET_KEY?.trim() ? "stripe" : null;
  if (paddleConfigured(env)) return "paddle";
  if (env === process.env ? stripeConfigured() : Boolean(env.STRIPE_SECRET_KEY?.trim())) return "stripe";
  return null;
}

export function paymentsConfigured(): boolean {
  return billingProvider() !== null;
}

/** The customer id this user has with the active provider, if any. */
export function billingCustomerId(user: {
  stripeCustomerId: string | null;
  paddleCustomerId: string | null;
}): string | null {
  const provider = billingProvider();
  if (provider === "paddle") return user.paddleCustomerId;
  if (provider === "stripe") return user.stripeCustomerId;
  return null;
}
