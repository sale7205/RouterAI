import { after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  accountJson,
  isSecureRequest,
  requestContext,
} from "@/lib/server/account/responses";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  passwordProblem,
} from "@/lib/server/account/password";
import { createSession, sessionCookie } from "@/lib/server/account/session";
import { createUser, emailProblem, normaliseEmail } from "@/lib/server/account/users";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";
import { issueToken } from "@/lib/server/account/tokens";
import { sendEmail, verificationRequired } from "@/lib/server/email/transport";
import { verificationEmail } from "@/lib/server/email/templates";
import { assertHuman } from "@/lib/server/turnstile";
import { assertNotBot } from "@/lib/server/botid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().min(3).max(254),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  name: z.string().max(80).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

export async function POST(request: Request) {
  try {
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.register);

    const body = await readJsonBody<unknown>(request, 8_192);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return accountJson(
        {
          error: {
            message: `Enter an email address and a password of at least ${MIN_PASSWORD_LENGTH} characters.`,
            code: "invalid_input",
          },
        },
        400,
      );
    }

    const emailIssue = emailProblem(parsed.data.email);
    if (emailIssue) {
      return accountJson({ error: { message: emailIssue, code: "invalid_email" } }, 400);
    }

    const passwordIssue = passwordProblem(parsed.data.password);
    if (passwordIssue) {
      return accountJson(
        { error: { message: passwordIssue, code: "weak_password" } },
        400,
      );
    }

    // After the cheap shape checks, before anything touches the database.
    await assertHuman(parsed.data.turnstileToken, request, "register");
    await assertNotBot("register");

    const email = normaliseEmail(parsed.data.email);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      // Deliberately explicit. Hiding this behind a generic message does not
      // hide much — the login form reveals it anyway — and it turns a common
      // mistake into a dead end.
      return accountJson(
        {
          error: {
            message: "An account with that email already exists. Sign in instead.",
            code: "email_taken",
          },
        },
        409,
      );
    }

    const user = await createUser({
      email,
      password: parsed.data.password,
      name: parsed.data.name,
    });

    after(async () => {
      try {
        const verifyToken = await issueToken(user.id, "EMAIL_VERIFICATION");
        await sendEmail({ to: user.email, ...verificationEmail(user.name, verifyToken) });
      } catch (error) {
        reportError(error, { where: "api/auth/register:verification-email" });
      }
    });

    const { token, expiresAt } = await createSession(user.id, requestContext(request));
    const response = accountJson({
      ok: true,
      user: { id: user.id, email: user.email },
      verificationRequired: verificationRequired(),
    });
    response.cookies.set(sessionCookie(token, expiresAt, isSecureRequest(request)));
    return response;
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/register" });
    return accountJson(
      { error: { message: "Could not create the account.", code: "server_error" } },
      500,
    );
  }
}
