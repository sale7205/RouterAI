import { requireUser } from "@/lib/server/account/require-user";
import { assertKnownHost, assertSameOrigin } from "@/lib/server/guard";
import { enforceSubjectLimit, RULES } from "@/lib/server/rate-limit";

/**
 * Common gate for every chat-history route: a known Host (so a DNS-rebinding
 * page cannot read anyone's history), a same-origin caller for writes, a real
 * session, and a per-account request budget.
 */
export async function chatRouteUser(request: Request, { write }: { write: boolean }) {
  assertKnownHost(request);
  if (write) assertSameOrigin(request);
  const { user } = await requireUser();
  await enforceSubjectLimit(user.id, RULES.chatSync);
  return user;
}

export const NO_STORE = { "Cache-Control": "no-store" };
