import { accountJson } from "@/lib/server/account/responses";
import { currentUser } from "@/lib/server/account/session";
import { issueToken } from "@/lib/server/account/tokens";
import { emailConfigured, sendEmail } from "@/lib/server/email/transport";
import { verificationEmail } from "@/lib/server/email/templates";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, enforceSubjectLimit, RULES } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sends a fresh verification link to the signed-in user's own address. */
export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.emailSend);

    const user = await currentUser();
    if (!user) throw new HttpError("Sign in to continue.", 401, "unauthenticated");
    if (user.emailVerifiedAt) return accountJson({ ok: true, alreadyVerified: true });

    if (!emailConfigured() && process.env.NODE_ENV === "production") {
      throw new HttpError("Email is not configured on this instance.", 503, "email_not_configured");
    }

    await enforceSubjectLimit(user.id, RULES.emailPerRecipient);

    const token = await issueToken(user.id, "EMAIL_VERIFICATION");
    const sent = await sendEmail({ to: user.email, ...verificationEmail(user.name, token) });
    if (!sent) {
      throw new HttpError("Could not send the email. Try again in a few minutes.", 502, "email_failed");
    }
    return accountJson({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/email/resend" });
    return accountJson(
      { error: { message: "Could not send the email.", code: "server_error" } },
      500,
    );
  }
}
