import { NextResponse } from "next/server";
import {
  OAUTH_PROVIDERS,
  OAUTH_STATE_COOKIE,
  exchangeCode,
  isOAuthProvider,
} from "@/lib/server/account/oauth";
import { isSecureRequest, requestContext } from "@/lib/server/account/responses";
import { createSession, sessionCookie } from "@/lib/server/account/session";
import { recordLogin, upsertOAuthUser } from "@/lib/server/account/users";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";
import { tokensMatch } from "@/lib/server/account/session";
import { reportError } from "@/lib/server/monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function appUrl(path: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const failure = (reason: string) =>
    NextResponse.redirect(appUrl(`/login?error=${reason}`));

  try {
    await enforceRateLimit(request, RULES.login);

    const { provider: providerId } = await context.params;
    if (!isOAuthProvider(providerId)) return failure("unknown_provider");

    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (url.searchParams.get("error")) return failure("cancelled");
    if (!code || !state) return failure("oauth_failed");

    // CSRF for the callback: the state must match the cookie this browser got
    // when it started the flow.
    const cookieHeader = request.headers.get("cookie") ?? "";
    const stateCookie = cookieHeader
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${OAUTH_STATE_COOKIE}=`))
      ?.slice(OAUTH_STATE_COOKIE.length + 1);

    if (!stateCookie) return failure("state_missing");
    const [cookieProvider, cookieState] = stateCookie.split(":");
    if (cookieProvider !== providerId || !cookieState) return failure("state_mismatch");
    if (!tokensMatch(cookieState, state)) return failure("state_mismatch");

    const provider = OAUTH_PROVIDERS[providerId];
    const accessToken = await exchangeCode(provider, code);
    const profile = await provider.fetchProfile(accessToken);

    const user = await upsertOAuthUser({
      provider: providerId,
      providerAccountId: profile.providerAccountId,
      email: profile.email,
      name: profile.name,
      imageUrl: profile.imageUrl,
    });

    if (user.disabledAt) return failure("account_disabled");

    const { token, expiresAt } = await createSession(user.id, requestContext(request));
    await recordLogin(user.id);

    const response = NextResponse.redirect(appUrl("/chat"));
    response.cookies.set(sessionCookie(token, expiresAt, isSecureRequest(request)));
    response.cookies.set({
      name: OAUTH_STATE_COOKIE,
      value: "",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    reportError(error, { where: "api/auth/oauth/callback" });
    return failure("oauth_failed");
  }
}
