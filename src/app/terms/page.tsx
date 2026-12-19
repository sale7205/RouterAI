import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import { optionalUser } from "@/lib/server/account/require-user";

export const dynamic = "force-dynamic";

/**
 * Placeholder terms. Replace with text your own lawyer has seen before taking
 * money — this is a starting outline, not legal advice.
 */
export default async function TermsPage() {
  const session = await optionalUser();
  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn={Boolean(session)} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Terms of service</h1>
        <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
          Placeholder. Have a lawyer review your terms before charging customers.
        </p>
        <div className="prose-chat mt-6 space-y-4 text-sm">
          <p>
            Router resells access to third-party language models. Your use of those
            models is also subject to each provider&apos;s own terms and acceptable use
            policies.
          </p>
          <p>
            Subscriptions renew monthly until cancelled. Included usage does not carry
            over between periods; purchased top-up balances do not expire. Cancelling
            stops future renewals and leaves access until the end of the paid period.
          </p>
          <p>
            We may suspend accounts that attempt to resell access, circumvent usage
            limits, or use the service for unlawful purposes.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
