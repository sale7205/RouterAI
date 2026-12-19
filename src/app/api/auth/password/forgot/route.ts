import { after } from "next/server";
import { z } from "zod";
import { accountJson } from "@/lib/server/account/responses";
import { issueToken } from "@/lib/server/account/tokens";
import { emailProblem, findUserByEmail, normaliseEmail } from "@/lib/server/account/users";
import { sendEmail } from "@/lib/server/email/transport";
import { passwordResetEmail } from "@/lib/server/email/templates";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, enforceSubjectLimit, RULES } from "@/lib/server/rate-limit";
import { assertHuman } from "@/lib/server/turnstile";
import { assertNotBot } from "@/lib/server/botid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().min(3).max(254),
  turnstileToken: z.string().max(2048).optional(),
});

/** Same answer whether or not the address has an account. */
const NEUTRAL = {
  ok: true,
  message: "If that address has an account, a reset link is on its way. It expires in 30 minutes.",
};

export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.emailSend);

    const parsed = schema.safeParse(await readJsonBody<unknown>(request, 4_096));
    if (!parsed.success || emailProblem(parsed.data.email)) {
      throw new HttpError("Enter a valid email address.", 400, "invalid_email");
    }

    await assertHuman(parsed.data.turnstileToken, request, "forgot-password");
    await assertNotBot("forgot");

    const email = normaliseEmail(parsed.data.email);
    // Caps how many reset emails one inbox can be sent, whoever asks.
    await enforceSubjectLimit(email, RULES.emailPerRecipient);

    // Runs after the response is sent: doing the lookup and token write only
    // for real accounts would otherwise let response time reveal which
    // addresses are registered.
    after(async () => {
      try {
        const user = await findUserByEmail(email);
        if (!user || user.disabledAt) return;
        const token = await issueToken(user.id, "PASSWORD_RESET");
        await sendEmail({ to: user.email, ...passwordResetEmail(user.name, token) });
      } catch (error) {
        reportError(error, { where: "api/auth/password/forgot:after" });
      }
    });

    return accountJson(NEUTRAL);
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/password/forgot" });
    return accountJson(
      { error: { message: "Could not start the reset.", code: "server_error" } },
      500,
    );
  }
}
