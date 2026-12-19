import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { type Plan, type TopUpPack } from "@/lib/billing/plans";
import { HttpError } from "../http";
import { appUrl } from "./stripe";

/**
 * Paddle Billing.
 *
 * Paddle is a merchant of record: it is the legal seller, so it calculates,
 * collects, and remits global sales tax and VAT automatically and pays the
 * balance out to your bank account.
 *
 * Environment:
 *   PADDLE_API_KEY          server-side key (pdl_live_… or pdl_sdbx_…)
 *   PADDLE_CLIENT_TOKEN     client-side token for Paddle.js (live_… / test_…)
 *   PADDLE_WEBHOOK_SECRET   secret of the notification destination
 *   PADDLE_ENVIRONMENT      sandbox | production (defaults from the key)
 *   PADDLE_PRICE_STARTER / _PRO / _MAX   recurring monthly price ids (pri_…)
 *   PADDLE_TOPUP_PRODUCT_ID product (pro_…) that one-off top-ups are sold under
 */

export function paddleConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PADDLE_API_KEY?.trim() && env.PADDLE_CLIENT_TOKEN?.trim());
}

export function paddleEnvironment(env: NodeJS.ProcessEnv = process.env): "sandbox" | "production" {
  const explicit = env.PADDLE_ENVIRONMENT?.trim().toLowerCase();
  if (explicit === "sandbox" || explicit === "production") return explicit;
  return env.PADDLE_API_KEY?.trim().startsWith("pdl_sdbx_") ? "sandbox" : "production";
}

function apiBase(): string {
  return paddleEnvironment() === "sandbox"
    ? "https://sandbox-api.paddle.com"
    : "https://api.paddle.com";
}

/** Public values the checkout page needs; never the API key. */
export function paddleClientConfig() {
  return {
    token: process.env.PADDLE_CLIENT_TOKEN?.trim() ?? "",
    environment: paddleEnvironment(),
  };
}

export function paddlePriceIdFor(plan: Plan): string | null {
  const value = process.env[`PADDLE_PRICE_${plan.id.toUpperCase()}`]?.trim();
  return value ? value : null;
}

export function planIdForPaddlePrice(priceId: string, plans: Plan[]): string | null {
  return plans.find((plan) => paddlePriceIdFor(plan) === priceId)?.id ?? null;
}

class PaddleApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PaddleApiError";
  }
}

async function paddle<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const key = process.env.PADDLE_API_KEY?.trim();
  if (!key) throw new HttpError("Payments are not configured on this instance yet.", 503, "payments_not_configured");

  const response = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Paddle-Version": "1",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });

  const text = await response.text();
  let parsed: { data?: T; error?: { code?: string; detail?: string } } = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    // Non-JSON error body; reported below without detail.
  }
  if (!response.ok) {
    throw new PaddleApiError(
      response.status,
      parsed.error?.code ?? "paddle_error",
      `Paddle ${method} ${path.split("?")[0]} failed: HTTP ${response.status} ${parsed.error?.code ?? ""} ${(parsed.error?.detail ?? "").slice(0, 200)}`,
    );
  }
  return parsed.data as T;
}

/**
 * The Paddle customer for a user, created on first checkout. The id is stored
 * on the user, which is how webhooks find the account later.
 */
async function ensureCustomer(user: {
  id: string;
  email: string;
  name: string | null;
  paddleCustomerId: string | null;
}): Promise<string> {
  if (user.paddleCustomerId) return user.paddleCustomerId;

  // Paddle allows one customer per email; reuse it if one already exists.
  const existing = await paddle<Array<{ id: string }>>(
    "GET",
    `/customers?email=${encodeURIComponent(user.email)}`,
  );
  const customerId =
    existing?.[0]?.id ??
    (
      await paddle<{ id: string }>("POST", "/customers", {
        email: user.email,
        ...(user.name ? { name: user.name.slice(0, 100) } : {}),
        custom_data: { userId: user.id },
      })
    ).id;

  // Another account may already hold this Paddle customer (changed email);
  // the unique index refuses that rather than silently sharing billing.
  await prisma.user.update({ where: { id: user.id }, data: { paddleCustomerId: customerId } });
  return customerId;
}

interface CheckoutUser {
  id: string;
  email: string;
  name: string | null;
  paddleCustomerId: string | null;
}

/**
 * Creates a Paddle transaction and returns the same-origin page that opens
 * Paddle's checkout for it. What is being bought is fixed here, server-side,
 * and recorded in custom_data for the webhook to read back.
 */
export async function createPaddleCheckout(
  user: CheckoutUser,
  purchase: { kind: "plan"; plan: Plan } | { kind: "topup"; pack: TopUpPack },
): Promise<string> {
  const customerId = await ensureCustomer(user);

  let items: unknown[];
  let customData: Record<string, string>;

  if (purchase.kind === "plan") {
    const priceId = paddlePriceIdFor(purchase.plan);
    if (!priceId) {
      throw new HttpError(
        `No Paddle price is configured for the ${purchase.plan.name} plan (PADDLE_PRICE_${purchase.plan.id.toUpperCase()}).`,
        503,
        "price_not_configured",
      );
    }
    items = [{ price_id: priceId, quantity: 1 }];
    customData = { userId: user.id, kind: "plan", planId: purchase.plan.id };
  } else {
    const productId = process.env.PADDLE_TOPUP_PRODUCT_ID?.trim();
    if (!productId) {
      throw new HttpError("Top-ups are not configured yet.", 503, "price_not_configured");
    }
    items = [
      {
        quantity: 1,
        price: {
          product_id: productId,
          description: `${purchase.pack.name} — one-off usage credit`,
          name: purchase.pack.name,
          unit_price: {
            amount: String(Math.round(purchase.pack.priceMicroUsd / 10_000)),
            currency_code: "USD",
          },
          billing_cycle: null,
        },
      },
    ];
    customData = { userId: user.id, kind: "topup", packId: purchase.pack.id };
  }

  const transaction = await paddle<{ id: string }>("POST", "/transactions", {
    items,
    customer_id: customerId,
    custom_data: customData,
    collection_mode: "automatic",
    checkout: { url: appUrl("/billing/checkout") },
  });

  return `/billing/checkout?_ptxn=${encodeURIComponent(transaction.id)}`;
}

/** A short-lived link to Paddle's customer portal for this user. */
export async function paddlePortalUrl(customerId: string, subscriptionId?: string | null): Promise<string> {
  const session = await paddle<{ urls: { general: { overview: string } } }>(
    "POST",
    `/customers/${encodeURIComponent(customerId)}/portal-sessions`,
    subscriptionId ? { subscription_ids: [subscriptionId] } : {},
  );
  return session.urls.general.overview;
}

/* -------------------------------------------------------------------------- */
/* Webhook signatures                                                          */
/* -------------------------------------------------------------------------- */

/** Paddle retries with a fresh timestamp, so old signatures are never needed. */
const SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verifies `Paddle-Signature: ts=…;h1=…` over `${ts}:${rawBody}` with
 * HMAC-SHA256. Accepts any listed h1 (Paddle sends several while a secret is
 * being rotated) and refuses stale timestamps so a captured request cannot be
 * replayed later.
 */
export function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;

  let ts = "";
  const signatures: string[] = [];
  for (const part of header.split(";")) {
    const [key, value] = part.split("=", 2).map((s) => s?.trim() ?? "");
    if (key === "ts") ts = value;
    if (key === "h1" && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }

  const timestamp = Number(ts);
  if (!/^\d{1,12}$/.test(ts) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(
    createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest("hex"),
  );
  return signatures.some((signature) => {
    const candidate = Buffer.from(signature);
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });
}
