import { prisma } from "@/lib/db";
import { PLANS, getPlan, getTopUpPack } from "@/lib/billing/plans";
import { creditBalance } from "@/lib/server/account/usage";
import { addMonth } from "@/lib/server/account/users";
import { planIdForPaddlePrice, verifyPaddleSignature } from "@/lib/server/billing/paddle";
import { sendEmail } from "@/lib/server/email/transport";
import { subscriptionEndedEmail } from "@/lib/server/email/templates";
import { reportError } from "@/lib/server/monitoring";
import type { SubscriptionStatus } from "@/generated/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Paddle notifications: the only thing that grants a paid plan or credits a
 * top-up when Paddle is the payment provider.
 *
 * Outside the session gate and CSRF guard on purpose — Paddle is not a
 * browser. It authenticates by HMAC signature over the raw body (checked
 * before anything is parsed), each event is processed once, and the account
 * is found through the Paddle customer id this app stored, not through
 * anything a buyer could influence.
 */

const MAX_BODY_BYTES = 1_000_000;

interface PaddleEvent {
  event_id: string;
  event_type: string;
  occurred_at?: string;
  data: Record<string, unknown>;
}

export async function POST(request: Request) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET?.trim();
  if (!secret) return new Response("Not configured.", { status: 503 });

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return new Response("Too large.", { status: 413 });

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return new Response("Too large.", { status: 413 });

  if (!verifyPaddleSignature(raw, request.headers.get("paddle-signature"), secret)) {
    return new Response("Invalid signature.", { status: 400 });
  }

  let event: PaddleEvent;
  try {
    event = JSON.parse(raw) as PaddleEvent;
    if (typeof event.event_id !== "string" || typeof event.event_type !== "string" || !event.data) {
      throw new Error("missing fields");
    }
  } catch {
    return new Response("Malformed event.", { status: 400 });
  }

  // Each event is applied once, however many times it is delivered.
  const eventKey = `paddle:${event.event_id}`;
  try {
    await prisma.processedWebhook.create({ data: { eventId: eventKey, type: event.event_type } });
  } catch {
    return Response.json({ received: true, duplicate: true });
  }

  try {
    await handle(event);
  } catch (error) {
    reportError(error, { where: "paddle-webhook", tags: { type: event.event_type } });
    // Forget the marker so Paddle's retry can succeed.
    await prisma.processedWebhook.delete({ where: { eventId: eventKey } }).catch(() => {});
    return new Response("Handler failed.", { status: 500 });
  }

  return Response.json({ received: true });
}

async function handle(event: PaddleEvent): Promise<void> {
  if (event.event_type.startsWith("subscription.")) {
    await applySubscription(event.data as unknown as PaddleSubscription, event);
    return;
  }
  if (event.event_type === "transaction.completed") {
    await creditTopUp(event.data as unknown as PaddleTransaction);
  }
}

/* -------------------------------------------------------------------------- */

interface PaddleCustomData {
  userId?: string;
  kind?: string;
  packId?: string;
}

interface PaddleTransaction {
  id: string;
  status: string;
  customer_id: string | null;
  subscription_id: string | null;
  custom_data: PaddleCustomData | null;
  items?: Array<{
    quantity?: number;
    price?: { product_id?: string; unit_price?: { amount?: string; currency_code?: string } };
  }>;
}

async function userForCustomer(customerId: string | null) {
  if (!customerId) return null;
  return prisma.user.findUnique({ where: { paddleCustomerId: customerId } });
}

async function creditTopUp(transaction: PaddleTransaction): Promise<void> {
  if (transaction.subscription_id || transaction.custom_data?.kind !== "topup") return;
  if (transaction.status !== "completed") return;

  const pack = getTopUpPack(transaction.custom_data.packId ?? "");
  if (!pack) return;

  // Only credit what was actually sold: our top-up product, at the pack price.
  const item = transaction.items?.[0];
  const expectedCents = String(Math.round(pack.priceMicroUsd / 10_000));
  const productOk = item?.price?.product_id === process.env.PADDLE_TOPUP_PRODUCT_ID?.trim();
  const amountOk =
    item?.price?.unit_price?.amount === expectedCents &&
    item?.price?.unit_price?.currency_code === "USD" &&
    (item?.quantity ?? 1) === 1;
  if (!productOk || !amountOk) {
    reportError(new Error("Paddle top-up did not match the pack it claims"), {
      where: "paddle-webhook",
      tags: { transaction: transaction.id, packId: pack.id },
    });
    return;
  }

  const user = await userForCustomer(transaction.customer_id);
  if (!user) {
    reportError(new Error("Paddle top-up for an unknown customer"), {
      where: "paddle-webhook",
      tags: { transaction: transaction.id },
    });
    return;
  }

  // Belt and braces on top of event idempotency: one credit per transaction.
  const already = await prisma.ledgerEntry.findFirst({
    where: { userId: user.id, stripeObjectId: transaction.id, reason: "TOPUP_PURCHASE" },
  });
  if (already) return;

  await creditBalance({
    userId: user.id,
    amountMicroUsd: pack.creditMicroUsd,
    reason: "TOPUP_PURCHASE",
    note: `${pack.name} (Paddle)`,
    stripeObjectId: transaction.id,
  });
}

/* -------------------------------------------------------------------------- */

interface PaddleSubscription {
  id: string;
  status: string;
  customer_id: string;
  custom_data: PaddleCustomData | null;
  items?: Array<{ price?: { id?: string } }>;
  current_billing_period?: { starts_at?: string; ends_at?: string } | null;
  scheduled_change?: { action?: string } | null;
}

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "ACTIVE",
  trialing: "TRIALING",
  past_due: "PAST_DUE",
  paused: "CANCELED",
  canceled: "CANCELED",
};

async function applySubscription(subscription: PaddleSubscription, event: PaddleEvent): Promise<void> {
  const user = await userForCustomer(subscription.customer_id);
  if (!user) {
    reportError(new Error("Paddle subscription for an unknown customer"), {
      where: "paddle-webhook",
      tags: { subscription: subscription.id, type: event.event_type },
    });
    return;
  }

  const previous = await prisma.subscription.findUnique({ where: { userId: user.id } });

  // An event about a subscription this account has since replaced is history.
  if (
    previous?.paddleSubscriptionId &&
    previous.paddleSubscriptionId !== subscription.id &&
    previous.planId !== "free" &&
    ["ACTIVE", "TRIALING", "PAST_DUE"].includes(previous.status) &&
    STATUS_MAP[subscription.status] === "CANCELED"
  ) {
    return;
  }

  const priceId = subscription.items?.[0]?.price?.id ?? null;
  const pricedPlan = priceId ? planIdForPaddlePrice(priceId, PLANS) : null;
  const status = STATUS_MAP[subscription.status] ?? "INCOMPLETE";
  const usable = status === "ACTIVE" || status === "TRIALING" || status === "PAST_DUE";
  const planId = usable && pricedPlan ? pricedPlan : "free";

  const start = subscription.current_billing_period?.starts_at
    ? new Date(subscription.current_billing_period.starts_at)
    : new Date();
  const end = subscription.current_billing_period?.ends_at
    ? new Date(subscription.current_billing_period.ends_at)
    : addMonth(start);

  const pastDueSince = status === "PAST_DUE" ? (previous?.pastDueSince ?? new Date()) : null;
  const fields = {
    planId,
    status,
    paddleSubscriptionId: subscription.id,
    paddlePriceId: priceId,
    currentPeriodStart: start,
    currentPeriodEnd: end,
    cancelAtPeriodEnd: subscription.scheduled_change?.action === "cancel",
    pastDueSince,
  };

  await prisma.subscription.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...fields },
    update: fields,
  });

  // Paddle emails receipts and payment problems itself as merchant of record;
  // this app only says goodbye when a paid plan actually ends.
  if (event.event_type === "subscription.canceled" && previous && previous.planId !== "free") {
    await sendEmail({
      to: user.email,
      ...subscriptionEndedEmail(user.name, getPlan(previous.planId).name),
      idempotencyKey: `subscription-ended:${event.event_id}`,
    });
  }
}
