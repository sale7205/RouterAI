import { randomBytes } from "node:crypto";
import { OAUTH_STATE_COOKIE } from "./cookie-names";

/**
 * Minimal OAuth 2.0 authorization-code support for the two providers that
 * matter for a developer-facing product. Deliberately hand-rolled: the flow is
 * ~60 lines per provider and avoids putting a beta auth library in the path of
 * every sign-in.
 */
export type OAuthProviderId = "google" | "github";

export interface OAuthProfile {
  providerAccountId: string;
  email: string;
  name?: string | null;
  imageUrl?: string | null;
}

export interface OAuthProvider {
  id: OAuthProviderId;
  label: string;
  scope: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  fetchProfile(accessToken: string): Promise<OAuthProfile>;
}

export const OAUTH_PROVIDERS: Record<OAuthProviderId, OAuthProvider> = {
  google: {
    id: "google",
    label: "Google",
    scope: "openid email profile",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
    async fetchProfile(accessToken) {
      const response = await fetch(
        "https://openidconnect.googleapis.com/v1/userinfo",
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) throw new Error("Google rejected the profile request.");
      const data = (await response.json()) as {
        sub: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!data.email || data.email_verified === false) {
        throw new Error("Your Google account has no verified email address.");
      }
      return {
        providerAccountId: data.sub,
        email: data.email,
        name: data.name ?? null,
        imageUrl: data.picture ?? null,
      };
    },
  },
  github: {
    id: "github",
    label: "GitHub",
    scope: "read:user user:email",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    clientIdEnv: "GITHUB_OAUTH_CLIENT_ID",
    clientSecretEnv: "GITHUB_OAUTH_CLIENT_SECRET",
    async fetchProfile(accessToken) {
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "router-app",
      };

      const userResponse = await fetch("https://api.github.com/user", { headers });
      if (!userResponse.ok) throw new Error("GitHub rejected the profile request.");
      const user = (await userResponse.json()) as {
        id: number;
        login: string;
        name?: string;
        avatar_url?: string;
        email?: string | null;
      };

      // A GitHub profile email can be private, so the verified list is the
      // reliable source.
      let email = user.email ?? null;
      if (!email) {
        const emailResponse = await fetch("https://api.github.com/user/emails", {
          headers,
        });
        if (emailResponse.ok) {
          const emails = (await emailResponse.json()) as Array<{
            email: string;
            primary: boolean;
            verified: boolean;
          }>;
          email =
            emails.find((entry) => entry.primary && entry.verified)?.email ??
            emails.find((entry) => entry.verified)?.email ??
            null;
        }
      }
      if (!email) {
        throw new Error("Your GitHub account has no verified email address.");
      }

      return {
        providerAccountId: String(user.id),
        email,
        name: user.name ?? user.login,
        imageUrl: user.avatar_url ?? null,
      };
    },
  },
};

export function isOAuthProvider(value: string): value is OAuthProviderId {
  return value === "google" || value === "github";
}

export function oauthCredentials(provider: OAuthProvider) {
  const clientId = process.env[provider.clientIdEnv]?.trim();
  const clientSecret = process.env[provider.clientSecretEnv]?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function oauthConfigured(id: OAuthProviderId): boolean {
  return oauthCredentials(OAUTH_PROVIDERS[id]) !== null;
}

export { OAUTH_STATE_COOKIE };

export function newState(): string {
  return randomBytes(24).toString("base64url");
}

/**
 * The redirect URI must match what is registered with the provider. It is
 * taken from APP_URL rather than the request, so a forged Host cannot redirect
 * the code somewhere else.
 */
export function redirectUri(providerId: OAuthProviderId): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/auth/oauth/${providerId}/callback`;
}

export async function exchangeCode(
  provider: OAuthProvider,
  code: string,
): Promise<string> {
  const credentials = oauthCredentials(provider);
  if (!credentials) throw new Error(`${provider.label} sign-in is not configured.`);

  const response = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(provider.id),
    }),
  });

  if (!response.ok) throw new Error(`${provider.label} rejected the sign-in code.`);

  const data = (await response.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!data.access_token) {
    throw new Error(data.error_description ?? `${provider.label} returned no token.`);
  }
  return data.access_token;
}
