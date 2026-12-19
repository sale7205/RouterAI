import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE } from "./cookie-names";

export { SESSION_COOKIE };

/** Long enough to be convenient, short enough that a stolen cookie expires. */
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** lastSeenAt is only written when it is this stale, to avoid a write per request. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface SessionContext {
  ip?: string;
  userAgent?: string;
}

/**
 * Issues a session. The cookie carries a random token; the database stores only
 * its SHA-256, so a leaked database does not hand an attacker live sessions.
 */
export async function createSession(
  userId: string,
  context: SessionContext = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      ip: context.ip?.slice(0, 64),
      userAgent: context.userAgent?.slice(0, 256),
    },
  });

  return { token, expiresAt };
}

export function sessionCookie(token: string, expiresAt: Date, secure: boolean) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    expires: expiresAt,
  };
}

export function clearedSessionCookie(secure: boolean) {
  return {
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 0,
  };
}

export type SessionUser = NonNullable<
  Awaited<ReturnType<typeof resolveSessionToken>>
>;

/** Looks up a session token and returns the user it belongs to, if still valid. */
export async function resolveSessionToken(token: string | undefined) {
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { subscription: true } } },
  });

  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    // Expired sessions are removed on sight rather than left to accumulate.
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  // A disabled account is signed out everywhere on its next request.
  if (session.user.disabledAt) {
    await prisma.session.deleteMany({ where: { userId: session.userId } }).catch(() => {});
    return null;
  }

  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch(() => {});
  }

  return {
    ...session.user,
    sessionId: session.id,
    sessionCreatedAt: session.createdAt,
  };
}

/** The signed-in user for the current request, or null. */
export async function currentUser() {
  const store = await cookies();
  return resolveSessionToken(store.get(SESSION_COOKIE)?.value);
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await prisma.session
    .deleteMany({ where: { tokenHash: hashToken(token) } })
    .catch(() => {});
}

/** Signs every device out — used after a password change. */
export async function destroyAllSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

/** Removes expired rows. Safe to call from a cron or a rare request. */
export async function pruneExpiredSessions(): Promise<number> {
  const { count } = await prisma.session.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  return count;
}

/** Constant-time compare for tokens handled outside the database lookup. */
export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
