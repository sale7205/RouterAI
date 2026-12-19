import { cookies } from "next/headers";
import { accountJson, isSecureRequest } from "@/lib/server/account/responses";
import {
  clearedSessionCookie,
  destroySession,
  SESSION_COOKIE,
} from "@/lib/server/account/session";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    // Still CSRF-checked: being signed out by another site is an annoyance
    // worth preventing.
    assertBrowserSafeRequest(request);

    const store = await cookies();
    await destroySession(store.get(SESSION_COOKIE)?.value);

    const response = accountJson({ ok: true });
    response.cookies.set(clearedSessionCookie(isSecureRequest(request)));
    return response;
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    return accountJson({ ok: true });
  }
}
