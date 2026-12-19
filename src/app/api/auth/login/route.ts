import { z } from "zod";
import {
  accountJson,
  isSecureRequest,
  requestContext,
} from "@/lib/server/account/responses";
import { verifyPassword } from "@/lib/server/account/password";
import { createSession, sessionCookie } from "@/lib/server/account/session";
import { findUserByEmail, normaliseEmail, recordLogin } from "@/lib/server/account/users";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, enforceSubjectLimit, RULES } from "@/lib/server/rate-limit";
import { assertNotBot } from "@/lib/server/botid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().min(3).max(254),
  password: z.string().min(1).max(200),
});

/** One message for every failure, so this cannot be used to enumerate accounts. */
const GENERIC_FAILURE = {
  error: {
    message: "That email and password do not match an account.",
    code: "invalid_credentials",
  },
};

export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.login);
    await assertNotBot("login");

    const body = await readJsonBody<unknown>(request, 8_192);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return accountJson(GENERIC_FAILURE, 401);

    // Per-account budget, independent of the caller's address: stops one
    // account being guessed at from a botnet's worth of IPs.
    await enforceSubjectLimit(normaliseEmail(parsed.data.email), RULES.loginPerEmail);

    const user = await findUserByEmail(parsed.data.email);

    // Always spend comparable time whether or not the account exists, so the
    // response time does not reveal which emails are registered.
    const storedHash =
      user?.passwordHash ??
      "scrypt$65536$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const ok = await verifyPassword(parsed.data.password, storedHash);

    if (!user || !user.passwordHash || !ok) {
      return accountJson(GENERIC_FAILURE, 401);
    }

    // Only said after a correct password, so it reveals nothing to a guesser.
    if (user.disabledAt) {
      return accountJson(
        {
          error: {
            message: "This account has been disabled. Contact support if you think this is a mistake.",
            code: "account_disabled",
          },
        },
        403,
      );
    }

    const { token, expiresAt } = await createSession(user.id, requestContext(request));
    await recordLogin(user.id);

    const response = accountJson({ ok: true, user: { id: user.id, email: user.email } });
    response.cookies.set(sessionCookie(token, expiresAt, isSecureRequest(request)));
    return response;
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/login" });
    return accountJson(
      { error: { message: "Could not sign in.", code: "server_error" } },
      500,
    );
  }
}
