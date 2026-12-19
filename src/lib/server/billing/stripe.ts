import Stripe from "stripe";

/**
 * Stripe is optional at build time: the app must still boot (and the pricing
 * page must still render) on a machine with no Stripe keys, so the client is
 * created lazily and its absence is a normal, reported state.
 */
let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY is not set. Add it to .env.local to take payments.",
    );
  }
  if (!client) {
    client = new Stripe(key, {
      typescript: true,
      appInfo: { name: "Router", version: "0.1.0" },
    });
  }
  return client;
}

export function appUrl(path = ""): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

export function webhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not set; webhooks cannot be verified.");
  }
  return secret;
}
