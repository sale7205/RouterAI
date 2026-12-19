import { HttpError } from "@/lib/server/http";
import { currentUser } from "./session";
import { ensureCurrentSubscription } from "./users";

/**
 * The signed-in user plus a subscription whose period covers now. Every route
 * that spends money goes through here.
 */
export async function requireUser() {
  const user = await currentUser();
  if (!user) {
    throw new HttpError("Sign in to continue.", 401, "unauthenticated");
  }
  const subscription = await ensureCurrentSubscription(user);
  return { user, subscription };
}

/** Same, but returns null instead of throwing — for pages that render either way. */
export async function optionalUser() {
  const user = await currentUser();
  if (!user) return null;
  const subscription = await ensureCurrentSubscription(user);
  return { user, subscription };
}
