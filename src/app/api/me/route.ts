import { accountJson } from "@/lib/server/account/responses";
import { optionalUser } from "@/lib/server/account/require-user";
import { getQuota } from "@/lib/server/account/usage";
import { microsToUsd } from "@/lib/billing/money";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the chat UI needs to show who is signed in and what is left. */
export async function GET() {
  const session = await optionalUser();
  if (!session) return accountJson({ signedIn: false }, 200);

  const { user, subscription } = session;
  const quota = await getQuota(user, subscription);

  return accountJson({
    signedIn: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      imageUrl: user.imageUrl,
    },
    plan: {
      id: quota.plan.id,
      name: quota.plan.name,
      tiers: quota.plan.tiers,
      canTopUp: quota.plan.canTopUp,
    },
    usage: {
      allowanceUsd: microsToUsd(quota.allowanceMicroUsd),
      spentUsd: microsToUsd(quota.spentMicroUsd),
      balanceUsd: microsToUsd(quota.balanceMicroUsd),
      remainingUsd: microsToUsd(quota.remainingMicroUsd),
      periodEnd: quota.periodEnd.toISOString(),
      requestsToday: quota.requestsToday,
      dailyRequestLimit: quota.dailyRequestLimit,
    },
  });
}
