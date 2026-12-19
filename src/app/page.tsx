import Link from "next/link";
import { ArrowRight, Check, Gauge, Layers, ShieldCheck, Zap } from "lucide-react";
import ChatApp from "@/components/ChatApp";
import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import { SELF_HOSTED_ACCOUNT } from "@/lib/account-types";
import { formatUsd } from "@/lib/billing/money";
import { PLANS } from "@/lib/billing/plans";
import { PROVIDERS, PROVIDER_IDS } from "@/lib/models";
import { optionalUser } from "@/lib/server/account/require-user";
import { providerAccessSummary } from "@/lib/server/keys";
import { isSelfHosted } from "@/lib/server/mode";

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    icon: Layers,
    title: "Every frontier model, one chat",
    body: "Claude, GPT-6 Astra & Sol, Gemini 4, DeepSeek V4, Kimi, Grok and Mistral in a single workspace. Switch models mid-conversation and compare answers on the same prompt.",
  },
  {
    icon: Gauge,
    title: "Usage you can see",
    body: "Every reply tracks token counts and cost. In SaaS mode, each plan includes a monthly allowance with a hard stop; in self-hosted mode, use your own .env API keys with zero markup.",
  },
  {
    icon: Zap,
    title: "Fast streaming, reasoning support",
    body: "Normalises Anthropic, OpenAI-compatible, and Google Gemini streams into one clean interface with collapsible reasoning traces and syntax-highlighted Markdown.",
  },
  {
    icon: ShieldCheck,
    title: "Built to be locked down",
    body: "API keys stay on the server and never reach a browser. Strict content security policy, CSRF/Host checks, secret redaction, and optional AES-256-GCM encrypted sync.",
  },
];

export default async function LandingPage() {
  // In self-hosted .env mode (default when DATABASE_URL is unset), go straight
  // into the multi-model chat workspace — no database, no login wall, no paywall.
  if (isSelfHosted()) {
    return (
      <ChatApp
        account={SELF_HOSTED_ACCOUNT}
        providerAccess={providerAccessSummary()}
      />
    );
  }

  const session = await optionalUser();
  const starter = PLANS.find((plan) => plan.id === "starter");

  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn={Boolean(session)} />

      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:py-28">
          <div className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-1 px-3 py-1 text-xs text-ink-muted">
              <span className="flex -space-x-1">
                {PROVIDER_IDS.map((id) => (
                  <span
                    key={id}
                    className="h-2.5 w-2.5 rounded-full ring-2 ring-surface-1"
                    style={{ backgroundColor: PROVIDERS[id].accent }}
                    aria-hidden
                  />
                ))}
              </span>
              {PROVIDER_IDS.length} providers, one interface
            </span>

            <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-6xl">
              One chat.
              <br className="hidden sm:block" /> Every frontier model.
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-ink-muted">
              Chat with Claude, GPT-6 Astra &amp; Sol, Gemini 4, DeepSeek V4,
              Kimi, Grok and Mistral in one unified interface with transparent
              per-message token and cost tracking.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href={session ? "/chat" : "/register"}
                className="focus-ring inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
              >
                {session ? "Open chat" : "Start free"}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link
                href="/pricing"
                className="focus-ring inline-flex items-center gap-2 rounded-xl border border-line px-5 py-2.5 text-sm font-medium text-ink-muted transition hover:bg-surface-2 hover:text-ink"
              >
                See pricing
              </Link>
            </div>

            <p className="mt-4 text-xs text-ink-faint">
              Free plan, no card required
              {starter ? ` · paid plans from ${formatUsd(starter.priceMicroUsd)}/month` : ""}
            </p>
          </div>
        </section>

        <section className="border-y border-line bg-surface-1/40">
          <div className="mx-auto grid w-full max-w-6xl gap-px bg-line px-0 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-surface-0 p-8">
                <Icon className="h-5 w-5 text-accent" aria-hidden />
                <h2 className="mt-4 text-base font-semibold tracking-tight">{title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-20">
          <div className="grid gap-10 md:grid-cols-2 md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Pay for what you use, inside a plan that does not surprise you.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-ink-muted">
                Every plan includes a monthly allowance of model usage. Cheap models
                barely touch it; frontier models cost more, and the app tells you
                which is which before you send. When the allowance runs out, nothing
                is charged silently — requests stop until you top up or upgrade.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm">
                {[
                  "Per-model rates published on the pricing page",
                  "Live balance in the chat header",
                  "Hard stop at your limit — never a surprise invoice",
                  "Cancel any time from the billing portal",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5 text-ink-muted">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-line bg-surface-1 p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                What a month looks like
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                {[
                  ["~1,000+ fast chats on Haiku 5.5 or GPT-6 Luna", "Free / Starter"],
                  ["~150 coding sessions on Sonnet 5.5 or GPT-6.2 Sol", "Starter"],
                  ["~60 deep reviews on Opus 5.5, Astra or Gemini 4", "Pro"],
                ].map(([what, plan]) => (
                  <div key={what} className="flex items-baseline justify-between gap-4">
                    <dt className="text-ink-muted">{what}</dt>
                    <dd className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-ink">
                      {plan}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-ink-faint">
                Rough figures for typical message sizes. Your account page shows the
                real numbers as you use them.
              </p>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
