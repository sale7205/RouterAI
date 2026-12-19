import { accountJson } from "@/lib/server/account/responses";
import { requireUser } from "@/lib/server/account/require-user";
import { appUrl, getStripe } from "@/lib/server/billing/stripe";
import { paddlePortalUrl } from "@/lib/server/billing/paddle";
import { billingProvider } from "@/lib/server/billing/provider";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError } from "@/lib/server/http";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";
import { reportError } from "@/lib/server/monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hands the subscriber to the provider's portal (Paddle or Stripe) for card changes, invoices,
 * plan switches and cancellation — none of which we should rebuild ourselves.
 */
export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.billing);

    const { user, subscription } = await requireUser();

    const provider = billingProvider();
    if (!provider) {
      throw new HttpError(
        "Payments are not configured on this instance yet.",
        503,
        "payments_not_configured",
      );
    }

    if (provider === "paddle") {
      if (!user.paddleCustomerId) {
        throw new HttpError("There is no billing account yet. Choose a plan first.", 400, "no_customer");
      }
      return accountJson({
        url: await paddlePortalUrl(user.paddleCustomerId, subscription.paddleSubscriptionId),
      });
    }

    if (!user.stripeCustomerId) {
      throw new HttpError(
        "There is no billing account yet. Choose a plan first.",
        400,
        "no_customer",
      );
    }

    const session = await getStripe().billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: appUrl("/account"),
    });

    return accountJson({ url: session.url });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/billing/portal" });
    return accountJson(
      { error: { message: "Could not open the billing portal.", code: "server_error" } },
      500,
    );
  }
}
