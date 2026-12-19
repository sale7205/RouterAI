import { z } from "zod";
import { prisma } from "@/lib/db";
import { accountJson, requestContext } from "@/lib/server/account/responses";
import { redeemToken } from "@/lib/server/account/tokens";
import { audit } from "@/lib/server/audit";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ token: z.string().max(128) });

/**
 * Confirms an address. Deliberately does not need a session: people often
 * open the email on a different device from the one they signed up on.
 */
export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.tokenRedeem);

    const parsed = schema.safeParse(await readJsonBody<unknown>(request, 2_048));
    const userId = parsed.success
      ? await redeemToken(parsed.data.token, "EMAIL_VERIFICATION")
      : null;

    if (!userId) {
      return accountJson(
        {
          error: {
            message: "That link is invalid or has expired. Sign in and ask for a new one.",
            code: "invalid_token",
          },
        },
        400,
      );
    }

    await prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });
    await audit({
      actorId: userId,
      action: "email.verified",
      targetUserId: userId,
      ip: requestContext(request).ip,
    });

    return accountJson({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/email/verify" });
    return accountJson(
      { error: { message: "Could not confirm the email.", code: "server_error" } },
      500,
    );
  }
}
