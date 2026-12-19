import { headers } from "next/headers";
import AuthShell from "@/components/auth/AuthShell";
import ForgotPasswordForm from "@/components/auth/ForgotPasswordForm";
import { turnstileSiteKey } from "@/lib/server/turnstile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reset password · Router" };

export default async function ForgotPasswordPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <AuthShell>
      <ForgotPasswordForm turnstileSiteKey={turnstileSiteKey()} nonce={nonce} />
    </AuthShell>
  );
}
