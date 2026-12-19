import { z } from "zod";
import { prisma } from "@/lib/db";
import { getPlan, getTopUpPack, stripePriceIdFor } from "@/lib/billing/plans";
import { microsToStripeAmount } from "@/lib/billing/money";
import { accountJson } from "@/lib/server/account/responses";
import { requireUser } from "@/lib/server/account/require-user";
import { appUrl, getStripe } from "@/lib/server/billing/stripe";
import { createPaddleCheckout } from "@/lib/server/billing/paddle";
import { billingProvider } from "@/lib/server/billing/provider";
import { verificationRequired } from "@/lib/server/email/transport";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";
import { reportError } from "@/lib/server/monitoring";
import { assertNotBot } from "@/lib/server/botid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  planId: z.string().max(40).optional(),
  packId: z.string().max(40).optional(),
});

export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.billing);
    await assertNotBot("checkout");

    const { user, subscription } = await requireUser();

    const provider = billingProvider();
    if (!provider) {
      throw new HttpError(
        "Payments are not configured on this instance yet.",
        503,
        "payments_not_configured",
      );
    }

    // A purchase is tied to the account's email at the payment provider, so
    // that address has to be proven first.
    if (verificationRequired() && !user.emailVerifiedAt) {
      throw new HttpError("Confirm your email address before buying.", 403, "email_unverified");
    }

    const parsed = schema.safeParse(await readJsonBody<unknown>(request, 4_096));
    if (!parsed.success) {
      throw new HttpError("Choose a plan or a top-up pack.", 400, "invalid_input");
    }

    // A second subscription would bill the customer twice; plan changes go
    // through the billing portal (or support) instead.
    const alreadySubscribed =
      !parsed.data.packId &&
      subscription.planId !== "free" &&
      ["ACTIVE", "TRIALING", "PAST_DUE"].includes(subscription.status) &&
      Boolean(subscription.paddleSubscriptionId || subscription.stripeSubscriptionId);
    if (alreadySubscribed) {
      throw new HttpError(
        "You already have a subscription. Use Manage billing on your account page to change or cancel it.",
        409,
        "already_subscribed",
      );
    }

    if (provider === "paddle") {
      if (parsed.data.packId) {
        const pack = getTopUpPack(parsed.data.packId);
        if (!pack) throw new HttpError("Unknown top-up pack.", 400, "unknown_pack");
        return accountJson({ url: await createPaddleCheckout(user, { kind: "topup", pack }) });
      }
      const plan = getPlan(parsed.data.planId);
      if (plan.priceMicroUsd === 0) {
        throw new HttpError("That plan does not need a checkout.", 400, "invalid_plan");
      }
      return accountJson({ url: await createPaddleCheckout(user, { kind: "plan", plan }) });
    }

    const stripe = getStripe();

    // Reuse the customer so a subscriber does not accumulate duplicates.
    let customerId = user.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name ?? undefined,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
      await prisma.user.update({
        where: { id: user.id },
        data: { stripeCustomerId: customerId },
      });
    }

    if (parsed.data.packId) {
      const pack = getTopUpPack(parsed.data.packId);
      if (!pack) throw new HttpError("Unknown top-up pack.", 400, "unknown_pack");

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: customerId,
        success_url: appUrl("/account?topup=success"),
        cancel_url: appUrl("/account?topup=cancelled"),
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: microsToStripeAmount(pack.priceMicroUsd),
              product_data: {
                name: `Router ${pack.name}`,
                description: "One-off usage credit. Does not expire.",
              },
            },
          },
        ],
        // Read back by the webhook to know what to credit.
        metadata: { userId: user.id, packId: pack.id },
        payment_intent_data: { metadata: { userId: user.id, packId: pack.id } },
      });

      return accountJson({ url: session.url });
    }

    const plan = getPlan(parsed.data.planId);
    if (plan.priceMicroUsd === 0) {
      throw new HttpError("That plan does not need a checkout.", 400, "invalid_plan");
    }

    const priceId = stripePriceIdFor(plan);
    if (!priceId) {
      throw new HttpError(
        `No Stripe price is configured for the ${plan.name} plan (${plan.stripePriceEnvVar}).`,
        503,
        "price_not_configured",
      );
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      success_url: appUrl("/account?checkout=success"),
      cancel_url: appUrl("/pricing?checkout=cancelled"),
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      subscription_data: { metadata: { userId: user.id, planId: plan.id } },
      metadata: { userId: user.id, planId: plan.id },
    });

    return accountJson({ url: session.url });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/billing/checkout" });
    return accountJson(
      { error: { message: "Could not start checkout.", code: "server_error" } },
      500,
    );
  }
}
