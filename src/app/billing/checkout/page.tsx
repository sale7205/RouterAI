import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import PaddleCheckout from "@/components/billing/PaddleCheckout";
import { optionalUser } from "@/lib/server/account/require-user";
import { paddleClientConfig } from "@/lib/server/billing/paddle";
import { billingProvider } from "@/lib/server/billing/provider";
import { appUrl } from "@/lib/server/billing/stripe";

export const dynamic = "force-dynamic";
export const metadata = { title: "Checkout · Router", robots: { index: false } };

/**
 * Paddle's "default payment link". Paddle sends buyers here with `_ptxn`;
 * this page loads Paddle.js, which opens the checkout for that transaction.
 * It is the only page whose CSP admits Paddle (see middleware.ts).
 */
export default async function CheckoutPage() {
  if (billingProvider() !== "paddle") notFound();
  if (!(await optionalUser())) redirect("/login?next=/pricing");

  const { token, environment } = paddleClientConfig();
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <AuthShell>
      <PaddleCheckout
        token={token}
        environment={environment}
        nonce={nonce}
        successUrl={appUrl("/account?checkout=success")}
      />
    </AuthShell>
  );
}
