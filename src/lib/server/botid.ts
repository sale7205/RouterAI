import { checkBotId } from "botid/server";
import { HttpError } from "./http";
import { reportError } from "./monitoring";

/**
 * Vercel BotID: invisible bot detection that needs no third-party account.
 * The browser side (src/instrumentation-client.ts) attaches a challenge
 * result to requests on the protected paths; this checks it server-side.
 *
 * Only enforced on Vercel deployments: elsewhere (local, CI) there is nothing
 * to verify against. BOTID=off disables it if it ever misbehaves.
 *
 * It fails open on an internal error — rate limits, the per-plan quotas and
 * Turnstile (if configured) still apply — and reports the error, rather than
 * locking every real user out because a dependency hiccuped.
 */
export function botIdActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL === "1" && env.BOTID?.trim().toLowerCase() !== "off";
}

export async function assertNotBot(where: string): Promise<void> {
  if (!botIdActive()) return;

  let verdict: { isBot: boolean; isVerifiedBot: boolean };
  try {
    verdict = await checkBotId();
  } catch (error) {
    reportError(error, { where: `botid:${where}` });
    return;
  }

  if (verdict.isBot && !verdict.isVerifiedBot) {
    throw new HttpError(
      "This request looked automated and was blocked. Refresh the page and try again.",
      403,
      "bot_detected",
    );
  }
}
