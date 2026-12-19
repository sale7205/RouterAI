import { notFound, redirect } from "next/navigation";
import { currentUser } from "./account/session";
import { HttpError } from "./http";

/**
 * Admin access.
 *
 * - The role is read from the database on every request; there is no client-
 *   side flag to flip. Accounts become admins only through `npm run admin`,
 *   which needs database access — the web app has no way to grant the role.
 * - A non-admin gets a 404, not a 403, so the console's existence is not
 *   advertised.
 * - Admin actions need a session signed in within the last few hours, so a
 *   cookie lifted from an old, forgotten session cannot be used to move money.
 */

const MAX_ADMIN_SESSION_AGE_MS =
  Math.max(1, Number(process.env.ADMIN_SESSION_MAX_AGE_HOURS ?? 12)) * 60 * 60 * 1000;

type AdminUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

function sessionIsFresh(user: AdminUser): boolean {
  return Date.now() - user.sessionCreatedAt.getTime() < MAX_ADMIN_SESSION_AGE_MS;
}

/** For API routes: throws HttpError. */
export async function requireAdmin(): Promise<AdminUser> {
  const user = await currentUser();
  if (!user) throw new HttpError("Sign in to continue.", 401, "unauthenticated");
  if (user.role !== "ADMIN") throw new HttpError("Not found.", 404, "not_found");
  if (!sessionIsFresh(user)) {
    throw new HttpError(
      "For admin actions, sign out and sign in again.",
      403,
      "reauthentication_required",
    );
  }
  return user;
}

/** For pages: 404 for non-admins, back to sign-in for a stale session. */
export async function requireAdminPage(path: string): Promise<AdminUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (user.role !== "ADMIN") notFound();
  if (!sessionIsFresh(user)) redirect(`/account?reauth=admin`);
  return user;
}
