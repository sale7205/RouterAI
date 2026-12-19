import Link from "next/link";
import { redirect } from "next/navigation";
import { CreditCard, Receipt } from "lucide-react";
import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import CheckoutButton from "@/components/billing/CheckoutButton";
import PortalButton from "@/components/billing/PortalButton";
import SignOutButton from "@/components/auth/SignOutButton";
import UsageMeter from "@/components/billing/UsageMeter";
import { TOP_UP_PACKS } from "@/lib/billing/plans";
import { formatUsd, formatUsdPrecise, microsToUsd } from "@/lib/billing/money";
import { getModel } from "@/lib/models";
import { optionalUser } from "@/lib/server/account/require-user";
import { getQuota, usageByModel } from "@/lib/server/account/usage";
import { billingCustomerId, paymentsConfigured } from "@/lib/server/billing/provider";
import { inPaymentGrace } from "@/lib/server/account/users";
import { verificationRequired } from "@/lib/server/email/transport";
import ResendVerificationButton from "@/components/auth/ResendVerificationButton";

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ reauth?: string }>;
}) {
  const { reauth } = await searchParams;
  const session = await optionalUser();
  if (!session) redirect("/login?next=/account");

  const { user, subscription } = session;
  const quota = await getQuota(user, subscription);
  const breakdown = await usageByModel(user.id, subscription.currentPeriodStart);
  const payments = paymentsConfigured();
  const hasBillingAccount = Boolean(billingCustomerId(user));

  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
            <p className="mt-1 text-sm text-ink-muted">{user.email}</p>
          </div>
          <div className="flex gap-2">
            {user.role === "ADMIN" && (
              <Link
                href="/admin"
                className="focus-ring rounded-lg border border-line px-3 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
              >
                Admin
              </Link>
            )}
            <SignOutButton />
          </div>
        </div>

        {reauth === "admin" && (
          <p className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
            The admin console needs a recent sign-in. Sign out and sign in again to open it.
          </p>
        )}

        {verificationRequired() && !user.emailVerifiedAt && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
            <span>Confirm {user.email} to start using your plan. Check your inbox for the link.</span>
            <ResendVerificationButton />
          </div>
        )}

        {subscription.status === "PAST_DUE" && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-danger">
            <span>
              {inPaymentGrace(subscription)
                ? `Your last payment failed. Update your card to keep ${quota.plan.name}; the payment will be retried automatically.`
                : "Your last payment failed and your account is on the Free plan until it goes through."}
            </span>
            {payments && hasBillingAccount && <PortalButton />}
          </div>
        )}

        <section className="mt-8 rounded-2xl border border-line bg-surface-1 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                Current plan
              </p>
              <p className="mt-1 text-xl font-semibold tracking-tight">
                {quota.plan.name}
                {quota.plan.priceMicroUsd > 0 && (
                  <span className="ml-2 text-sm font-normal text-ink-muted">
                    {formatUsd(quota.plan.priceMicroUsd)}/month
                  </span>
                )}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                Renews {quota.periodEnd.toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
                {subscription.cancelAtPeriodEnd ? " · cancels at period end" : ""}
              </p>
            </div>

            <div className="flex gap-2">
              <Link
                href="/pricing"
                className="focus-ring rounded-lg border border-line px-3 py-2 text-sm font-medium transition hover:bg-surface-2"
              >
                {quota.plan.id === "free" ? "Upgrade" : "Change plan"}
              </Link>
              {payments && hasBillingAccount && <PortalButton />}
            </div>
          </div>

          <UsageMeter
            allowanceUsd={microsToUsd(quota.allowanceMicroUsd)}
            spentUsd={microsToUsd(quota.spentMicroUsd)}
            balanceUsd={microsToUsd(quota.balanceMicroUsd)}
            remainingUsd={microsToUsd(quota.remainingMicroUsd)}
            requestsToday={quota.requestsToday}
            dailyRequestLimit={quota.dailyRequestLimit}
          />
        </section>

        <section className="mt-6 rounded-2xl border border-line bg-surface-1 p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <Receipt className="h-4 w-4 text-ink-muted" aria-hidden />
            Usage this period
          </h2>

          {breakdown.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">
              Nothing yet this period.{" "}
              <Link href="/chat" className="focus-ring rounded text-accent hover:underline">
                Start a chat
              </Link>
              .
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[32rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-ink-faint">
                    <th className="pb-2 font-semibold">Model</th>
                    <th className="pb-2 text-right font-semibold">Messages</th>
                    <th className="pb-2 text-right font-semibold">Tokens</th>
                    <th className="pb-2 text-right font-semibold">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdown.map((row) => (
                    <tr key={row.modelId} className="border-b border-line last:border-0">
                      <td className="py-2.5 font-medium">
                        {getModel(row.modelId)?.label ?? row.modelId}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-ink-muted">
                        {row.requests.toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-ink-muted">
                        {(row.inputTokens + row.outputTokens).toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {formatUsdPrecise(row.spentMicroUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {quota.plan.canTopUp && payments && (
          <section className="mt-6 rounded-2xl border border-line bg-surface-1 p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <CreditCard className="h-4 w-4 text-ink-muted" aria-hidden />
              Add usage
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              One-off top-ups never expire and are only spent once this month&apos;s
              allowance is gone.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {TOP_UP_PACKS.map((pack) => (
                <div key={pack.id} className="rounded-xl border border-line bg-surface-0 p-4">
                  <p className="text-lg font-semibold tracking-tight">
                    {formatUsd(pack.priceMicroUsd)}
                  </p>
                  <p className="mb-3 mt-0.5 text-xs text-ink-muted">
                    {formatUsd(pack.creditMicroUsd)} of usage
                  </p>
                  <CheckoutButton packId={pack.id} label="Buy" signedIn subtle />
                </div>
              ))}
            </div>
          </section>
        )}

        {!payments && (
          <p className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
            Payments are not configured on this instance. Set the Paddle (or Stripe) keys and
            plan price ids to enable upgrades and top-ups.
          </p>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
