import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import AuthForm from "@/components/auth/AuthForm";
import { oauthConfigured } from "@/lib/server/account/oauth";
import { optionalUser } from "@/lib/server/account/require-user";
import { turnstileSiteKey } from "@/lib/server/turnstile";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  // Someone already signed in has no business on this page.
  if (await optionalUser()) redirect("/chat");

  const providers = {
    google: oauthConfigured("google"),
    github: oauthConfigured("github"),
  };

  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <AuthShell>
      <Suspense fallback={null}>
        <AuthForm
          mode="register"
          providers={providers}
          turnstileSiteKey={turnstileSiteKey()}
          nonce={nonce}
        />
      </Suspense>
    </AuthShell>
  );
}
