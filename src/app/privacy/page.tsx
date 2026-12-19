import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import { optionalUser } from "@/lib/server/account/require-user";

export const dynamic = "force-dynamic";

/** Placeholder privacy notice describing what the app actually does today. */
export default async function PrivacyPage() {
  const session = await optionalUser();
  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn={Boolean(session)} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
        <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warn">
          Placeholder. Check this against your obligations before launch.
        </p>
        <div className="prose-chat mt-6 space-y-4 text-sm">
          <p>
            <strong>What is stored on our servers:</strong> your email address, a hash
            of your password, sign-in sessions (with the IP address and browser they
            came from), your subscription state, and one row per request recording the
            model, token counts and cost.
          </p>
          <p>
            <strong>Your conversations:</strong> saved to your account so they follow
            you between devices. Each conversation is encrypted with AES-256-GCM before
            it is written to the database, so the stored copy cannot be read without the
            server&apos;s encryption key. Deleting a chat removes its contents
            immediately; a bare deletion marker is kept for 90 days so your other
            devices learn about it.
          </p>
          <p>
            <strong>Email:</strong> we send account email (address confirmation,
            password resets, payment problems) through our email provider. We do not
            send marketing email.
          </p>
          <p>
            <strong>What we send to providers:</strong> the messages in the
            conversation you are sending, to the provider of the model you selected,
            for as long as it takes to answer. Their retention policies apply to that
            data.
          </p>
          <p>
            <strong>Payments:</strong> handled by Paddle, our reseller and merchant of
            record, which processes your payment details and handles tax and invoices.
            We store a customer id and subscription status; card details never reach
            our servers.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
