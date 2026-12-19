import { redirect } from "next/navigation";
import ChatApp from "@/components/ChatApp";
import { SELF_HOSTED_ACCOUNT } from "@/lib/account-types";
import { microsToUsd } from "@/lib/billing/money";
import { optionalUser } from "@/lib/server/account/require-user";
import { getQuota } from "@/lib/server/account/usage";
import { verificationRequired } from "@/lib/server/email/transport";
import { providerAccessSummary } from "@/lib/server/keys";
import { isSelfHosted } from "@/lib/server/mode";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const providerAccess = providerAccessSummary();

  if (isSelfHosted()) {
    return <ChatApp account={SELF_HOSTED_ACCOUNT} providerAccess={providerAccess} />;
  }

  const session = await optionalUser();
  if (!session) redirect("/login");

  const { user, subscription } = session;
  const quota = await getQuota(user, subscription);

  // Rendered server-side so the header shows the real balance on first paint
  // rather than flashing a placeholder.
  return (
    <ChatApp
      providerAccess={providerAccess}
      account={{
        mode: "saas",
        userId: user.id,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        verificationRequired: verificationRequired(),
        name: user.name,
        planId: quota.plan.id,
        planName: quota.plan.name,
        tiers: quota.plan.tiers,
        canTopUp: quota.plan.canTopUp,
        remainingUsd: microsToUsd(quota.remainingMicroUsd),
        allowanceUsd: microsToUsd(quota.allowanceMicroUsd),
        spentUsd: microsToUsd(quota.spentMicroUsd),
        requestsToday: quota.requestsToday,
        dailyRequestLimit: quota.dailyRequestLimit,
      }}
    />
  );
}
