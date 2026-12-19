import { HttpError } from "./http";
import { clientKey } from "./rate-limit";
import { reportError } from "./monitoring";

/**
 * Cloudflare Turnstile: a privacy-friendly CAPTCHA that usually never shows a
 * puzzle. It guards the two forms bots love — sign-up (each account carries a
 * free allowance we pay for) and password reset (each one sends an email).
 *
 * Off unless both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set, so
 * local development needs nothing. Verification is always server-side: the
 * widget's token proves nothing until Cloudflare confirms it.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileAction = "register" | "forgot-password";

export function turnstileSiteKey(): string | null {
  const site = process.env.TURNSTILE_SITE_KEY?.trim();
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  return site && secret ? site : null;
}

interface SiteverifyResult {
  success: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
}

function expectedHostname(): string | null {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL).hostname : null;
  } catch {
    return null;
  }
}

/** Throws unless the request carries a fresh, valid Turnstile token. */
export async function assertHuman(
  token: unknown,
  request: Request,
  action: TurnstileAction,
): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!turnstileSiteKey() || !secret) return;

  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    throw new HttpError(
      "Complete the security check and try again.",
      400,
      "captcha_required",
    );
  }

  const form = new URLSearchParams({ secret, response: token });
  const ip = clientKey(request);
  if (ip !== "shared") form.set("remoteip", ip);

  let result: SiteverifyResult;
  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(8_000),
    });
    result = (await response.json()) as SiteverifyResult;
  } catch (error) {
    // Fail closed: during a Turnstile outage sign-ups pause rather than open
    // the door to every bot at once.
    reportError(error, { where: "turnstile" });
    throw new HttpError(
      "The security check is unavailable right now. Try again in a minute.",
      503,
      "captcha_unavailable",
    );
  }

  // Cloudflare's documented test secrets (1x000…, 2x000…, 3x000…) answer with
  // a placeholder hostname, so the hostname check only applies to real keys.
  const testKey = /^[123]x0{30,}/i.test(secret);
  const host = testKey ? null : expectedHostname();
  const valid =
    result.success === true &&
    // A token minted for another form (or another site) is not accepted here.
    (!result.action || result.action === action) &&
    (!host || !result.hostname || result.hostname === host);

  if (!valid) {
    throw new HttpError(
      "The security check did not pass. Refresh the page and try again.",
      400,
      "captcha_failed",
    );
  }
}
