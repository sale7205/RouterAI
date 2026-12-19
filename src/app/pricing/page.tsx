import Link from "next/link";
import { Check } from "lucide-react";
import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import CheckoutButton from "@/components/billing/CheckoutButton";
import { PLANS, TOP_UP_PACKS } from "@/lib/billing/plans";
import { formatUsd } from "@/lib/billing/money";
import { MODEL_RATES, RETAIL_MARGIN } from "@/lib/billing/rate-card";
import { MODELS, PROVIDERS } from "@/lib/models";
import { optionalUser } from "@/lib/server/account/require-user";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TIER_LABEL: Record<string, string> = {
  economy: "Fast",
  standard: "Standard",
  premium: "Frontier",
};

export default async function PricingPage() {
  const session = await optionalUser();
  const currentPlanId = session?.subscription.planId ?? null;

  // The public rate card is derived from the same table the biller uses, so
  // what is advertised and what is charged cannot drift apart.
  const rateRows = MODELS.filter((model) => MODEL_RATES[model.id]).map((model) => {
    const rate = MODEL_RATES[model.id];
    return {
      id: model.id,
      label: model.label,
      provider: PROVIDERS[model.provider].label,
      accent: PROVIDERS[model.provider].accent,
      tier: rate.tier,
      inputPerMillion: rate.inputUsdPerMillion * RETAIL_MARGIN,
      outputPerMillion: rate.outputUsdPerMillion * RETAIL_MARGIN,
    };
  });

  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn={Boolean(session)} />

      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 py-16">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Simple plans, metered honestly
            </h1>
            <p className="mt-3 text-ink-muted">
              Every plan includes an allowance of model usage. You see what each
              message costs, and nothing is charged beyond your plan without you
              choosing it.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const isCurrent = currentPlanId === plan.id;
              const featured = plan.id === "pro";
              return (
                <div
                  key={plan.id}
                  className={cn(
                    "flex flex-col rounded-2xl border bg-surface-1 p-6",
                    featured ? "border-accent/60 ring-1 ring-accent/30" : "border-line",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold tracking-tight">{plan.name}</h2>
                    {featured && (
                      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                        Popular
                      </span>
                    )}
                  </div>

                  <p className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold tracking-tight">
                      {formatUsd(plan.priceMicroUsd)}
                    </span>
                    <span className="text-sm text-ink-faint">/month</span>
                  </p>

                  <p className="mt-2 text-sm text-ink-muted">{plan.tagline}</p>

                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {plan.highlights.map((line) => (
                      <li key={line} className="flex items-start gap-2 text-ink-muted">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6">
                    {isCurrent ? (
                      <span className="block rounded-lg border border-line px-3 py-2 text-center text-sm text-ink-muted">
                        Your current plan
                      </span>
                    ) : plan.priceMicroUsd === 0 ? (
                      <Link
                        href={session ? "/account" : "/register"}
                        className="focus-ring block rounded-lg border border-line px-3 py-2 text-center text-sm font-medium transition hover:bg-surface-2"
                      >
                        {session ? "Manage plan" : "Start free"}
                      </Link>
                    ) : (
                      <CheckoutButton
                        planId={plan.id}
                        label={session ? `Upgrade to ${plan.name}` : `Choose ${plan.name}`}
                        signedIn={Boolean(session)}
                        featured={featured}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="border-y border-line bg-surface-1/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-14">
            <h2 className="text-xl font-semibold tracking-tight">
              What each model draws from your allowance
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-ink-muted">
              Prices are per million tokens — roughly 750,000 words. A typical short
              exchange is a few thousand tokens, so a fast model costs a fraction of a
              cent and a frontier model costs a few cents.
            </p>

            <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-surface-0">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-ink-faint">
                    <th className="px-4 py-3 font-semibold">Model</th>
                    <th className="px-4 py-3 font-semibold">Tier</th>
                    <th className="px-4 py-3 text-right font-semibold">Input / 1M</th>
                    <th className="px-4 py-3 text-right font-semibold">Output / 1M</th>
                  </tr>
                </thead>
                <tbody>
                  {rateRows.map((row) => (
                    <tr key={row.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: row.accent }}
                            aria-hidden
                          />
                          <span className="font-medium">{row.label}</span>
                          <span className="text-xs text-ink-faint">{row.provider}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-ink-muted">{TIER_LABEL[row.tier]}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">
                        ${row.inputPerMillion.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">
                        ${row.outputPerMillion.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-14">
          <h2 className="text-xl font-semibold tracking-tight">Run out mid-month?</h2>
          <p className="mt-2 max-w-2xl text-sm text-ink-muted">
            Top-ups are one-off purchases on paid plans. They never expire and are
            only spent once the monthly allowance is gone.
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {TOP_UP_PACKS.map((pack) => (
              <div key={pack.id} className="rounded-xl border border-line bg-surface-1 p-5">
                <p className="text-lg font-semibold tracking-tight">
                  {formatUsd(pack.priceMicroUsd)}
                </p>
                <p className="mt-1 text-sm text-ink-muted">
                  buys {formatUsd(pack.creditMicroUsd)} of model usage
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
