import { NextResponse } from "next/server";
import {
  OAUTH_PROVIDERS,
  OAUTH_STATE_COOKIE,
  isOAuthProvider,
  newState,
  oauthCredentials,
  redirectUri,
} from "@/lib/server/account/oauth";
import { isSecureRequest } from "@/lib/server/account/responses";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";
import { fromHttpError, HttpError } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts the OAuth dance: mint state, stash it in a cookie, redirect out. */
export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  try {
    await enforceRateLimit(request, RULES.login);

    const { provider: providerId } = await context.params;
    if (!isOAuthProvider(providerId)) {
      return NextResponse.redirect(new URL("/login?error=unknown_provider", request.url));
    }

    const provider = OAUTH_PROVIDERS[providerId];
    const credentials = oauthCredentials(provider);
    if (!credentials) {
      return NextResponse.redirect(
        new URL("/login?error=provider_not_configured", request.url),
      );
    }

    const state = newState();
    const authorize = new URL(provider.authorizeUrl);
    authorize.searchParams.set("client_id", credentials.clientId);
    authorize.searchParams.set("redirect_uri", redirectUri(providerId));
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", provider.scope);
    authorize.searchParams.set("state", state);
    if (providerId === "google") {
      authorize.searchParams.set("access_type", "online");
      authorize.searchParams.set("prompt", "select_account");
    }

    const response = NextResponse.redirect(authorize.toString());
    // The state cookie is what proves the callback belongs to this browser.
    response.cookies.set({
      name: OAUTH_STATE_COOKIE,
      value: `${providerId}:${state}`,
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(request),
      path: "/",
      maxAge: 600,
    });
    return response;
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/auth/oauth" });
    return NextResponse.redirect(new URL("/login?error=oauth_failed", request.url));
  }
}
