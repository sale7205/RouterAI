import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { getPlan, getTopUpPack, planForStripePrice } from "@/lib/billing/plans";
import { creditBalance } from "@/lib/server/account/usage";
import { PAST_DUE_GRACE_MS, addMonth } from "@/lib/server/account/users";
import { sendEmail } from "@/lib/server/email/transport";
import { paymentFailedEmail, subscriptionEndedEmail } from "@/lib/server/email/templates";
import { reportError } from "@/lib/server/monitoring";
import { getStripe, webhookSecret } from "@/lib/server/billing/stripe";
import type { SubscriptionStatus } from "@/generated/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe is the source of truth for what someone has paid for; this endpoint is
 * how that truth reaches the database.
 *
 * It is deliberately outside the session gate and the CSRF guard — Stripe is
 * not a browser and has no cookie. Its authentication is the signature over
 * the raw body, which is why the body is read as text and never parsed first.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header.", { status: 400 });
  }

  let event: Stripe.Event;
  try {
    const raw = await request.text();
    event = getStripe().webhooks.constructEvent(raw, signature, webhookSecret());
  } catch (error) {
    // A bad signature is the normal shape of an attack here, so it stays a
    // terse 400 with no detail.
    reportError(error, { where: "stripe-webhook:signature" });
    return new Response("Invalid signature.", { status: 400 });
  }

  // Stripe retries, and a replayed event must not credit an account twice.
  try {
    await prisma.processedWebhook.create({
      data: { eventId: event.id, type: event.type },
    });
  } catch {
    return Response.json({ received: true, duplicate: true });
  }

  try {
    await handleEvent(event, event.id);
  } catch (error) {
    reportError(error, { where: "stripe-webhook", tags: { type: event.type } });
    // Forget the idempotency marker so Stripe's retry can succeed.
    await prisma.processedWebhook
      .delete({ where: { eventId: event.id } })
      .catch(() => {});
    return new Response("Handler failed.", { status: 500 });
  }

  return Response.json({ received: true });
}

async function handleEvent(event: Stripe.Event, eventId: string): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode === "payment") {
        await creditTopUp(session);
      }
      // Subscription checkouts are applied by the subscription events below,
      // which carry the authoritative period and status.
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      await applySubscription(event.data.object, event.type, eventId);
      break;
    }

    case "invoice.payment_failed": {
      await notifyPaymentFailed(event.data.object, eventId);
      break;
    }

    default:
      break;
  }
}

async function creditTopUp(session: Stripe.Checkout.Session): Promise<void> {
  const userId = session.metadata?.userId;
  const packId = session.metadata?.packId;
  if (!userId || !packId) return;
  if (session.payment_status !== "paid") return;

  const pack = getTopUpPack(packId);
  if (!pack) return;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;

  await creditBalance({
    userId,
    amountMicroUsd: pack.creditMicroUsd,
    reason: "TOPUP_PURCHASE",
    note: pack.name,
    stripeObjectId: session.id,
  });
}

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "ACTIVE",
  trialing: "TRIALING",
  past_due: "PAST_DUE",
  unpaid: "PAST_DUE",
  canceled: "CANCELED",
  incomplete: "INCOMPLETE",
  incomplete_expired: "CANCELED",
  paused: "CANCELED",
};

function customerIdOf(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null): string | null {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
}

/**
 * Dunning: tell the customer their card failed while Stripe retries it, and
 * start the grace period during which their paid limits stay in place.
 */
async function notifyPaymentFailed(invoice: Stripe.Invoice, eventId: string): Promise<void> {
  const customerId = customerIdOf(invoice.customer);
  if (!customerId) return;

  const user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
    include: { subscription: true },
  });
  if (!user || !user.subscription) return;

  // Start the grace clock at the first failure only, so retries do not extend it.
  const pastDueSince = user.subscription.pastDueSince ?? new Date();
  if (!user.subscription.pastDueSince) {
    await prisma.subscription.update({
      where: { id: user.subscription.id },
      data: { pastDueSince },
    });
  }

  const remainingMs = PAST_DUE_GRACE_MS - (Date.now() - pastDueSince.getTime());
  const graceDays = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));

  await sendEmail({
    to: user.email,
    ...paymentFailedEmail(user.name, getPlan(user.subscription.planId).name, graceDays),
    idempotencyKey: `payment-failed:${eventId}`,
  });
}

async function applySubscription(
  subscription: Stripe.Subscription,
  eventType: string,
  eventId: string,
): Promise<void> {
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;

  const user =
    (subscription.metadata?.userId
      ? await prisma.user.findUnique({
          where: { id: subscription.metadata.userId },
        })
      : null) ??
    (await prisma.user.findFirst({ where: { stripeCustomerId: customerId } }));

  if (!user) {
    reportError(new Error("Stripe subscription for an unknown customer"), {
      where: "stripe-webhook",
      tags: { customerId },
    });
    return;
  }

  const previous = await prisma.subscription.findUnique({ where: { userId: user.id } });

  const item = subscription.items.data[0];
  const priceId = item?.price?.id ?? null;
  const plan = priceId ? planForStripePrice(priceId) : null;

  const status = STATUS_MAP[subscription.status] ?? "INCOMPLETE";
  const active = status === "ACTIVE" || status === "TRIALING";

  // A cancelled subscription falls back to the free plan. A past-due one keeps
  // its plan id: effectivePlan() honours it only during the grace period.
  const pastDue = status === "PAST_DUE";
  const planId = (active || pastDue) && plan ? plan.id : "free";
  const pastDueSince = pastDue ? (previous?.pastDueSince ?? new Date()) : null;

  // Period bounds live on the item in current Stripe API versions.
  const periodStart = item?.current_period_start
    ? new Date(item.current_period_start * 1000)
    : new Date();
  const periodEnd = item?.current_period_end
    ? new Date(item.current_period_end * 1000)
    : addMonth(periodStart);

  await prisma.subscription.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      planId,
      status,
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
      pastDueSince,
    },
    update: {
      planId,
      status,
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
      pastDueSince,
    },
  });

  // Tell someone whose paid plan just ended, once.
  const wasPaid = previous && previous.planId !== "free";
  if (eventType === "customer.subscription.deleted" && wasPaid) {
    await sendEmail({
      to: user.email,
      ...subscriptionEndedEmail(user.name, getPlan(previous.planId).name),
      idempotencyKey: `subscription-ended:${eventId}`,
    });
  }

  if (!user.stripeCustomerId) {
    await prisma.user.update({
      where: { id: user.id },
      data: { stripeCustomerId: customerId },
    });
  }
}
