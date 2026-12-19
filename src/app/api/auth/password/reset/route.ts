import { after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  MAX_PASSWORD_LENGTH,
  hashPassword,
  passwordProblem,
} from "@/lib/server/account/password";
import { accountJson, isSecureRequest, requestContext } from "@/lib/server/account/responses";
import { createSession, sessionCookie } from "@/lib/server/account/session";
import { redeemToken } from "@/lib/server/account/tokens";
import { audit } from "@/lib/server/audit";
import { sendEmail } from "@/lib/server/email/transport";
import { passwordChangedEmail } from "@/lib/server/email/templates";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  token: z.string().max(128),
  password: z.string().max(MAX_PASSWORD_LENGTH),
});

export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.tokenRedeem);

    const parsed = schema.safeParse(await readJsonBody<unknown>(request, 4_096));
    if (!parsed.success) {
      throw new HttpError("Enter a new password.", 400, "invalid_input");
    }

    // Checked before the token is spent, so a weak choice does not burn the link.
    const weakness = passwordProblem(parsed.data.password);
    if (weakness) throw new HttpError(weakness, 400, "weak_password");

    const userId = await redeemToken(parsed.data.token, "PASSWORD_RESET");
    if (!userId) {
      throw new HttpError(
        "That reset link is invalid or has expired. Ask for a new one.",
        400,
        "invalid_token",
      );
    }

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { disabledAt: true },
    });
    if (!existing || existing.disabledAt) {
      throw new HttpError("This account has been disabled.", 403, "account_disabled");
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const context = requestContext(request);

    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        // Following the link proves control of the inbox.
        data: { passwordHash, emailVerifiedAt: new Date() },
      });
      // Every existing session dies: if the reset was because of a takeover,
      // the intruder is signed out too.
      await tx.session.deleteMany({ where: { userId } });
      await tx.verificationToken.deleteMany({
        where: { userId, purpose: "PASSWORD_RESET", consumedAt: null },
      });
      await audit({ actorId: userId, action: "password.reset", targetUserId: userId, ip: context.ip }, tx);
      return updated;
    });

    after(() => sendEmail({ to: user.email, ...passwordChangedEmail(user.name) }));

    const { token, expiresAt } = await createSession(user.id, context);
    const response = accountJson({ ok: true });
    response.cookies.set(sessionCookie(token, expiresAt, isSecureRequest(request)));
    return response;
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/password/reset" });
    return accountJson(
      { error: { message: "Could not reset the password.", code: "server_error" } },
      500,
    );
  }
}
