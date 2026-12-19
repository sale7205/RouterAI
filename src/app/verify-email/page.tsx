import AuthShell from "@/components/auth/AuthShell";
import VerifyEmail from "@/components/auth/VerifyEmail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirm email · Router", robots: { index: false } };

export default function VerifyEmailPage() {
  return (
    <AuthShell>
      <VerifyEmail />
    </AuthShell>
  );
}
