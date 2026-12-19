/**
 * Deployment mode detection (Edge-runtime safe).
 *
 * Router supports two modes out of the box:
 *
 * 1. `self-hosted` (default when `DATABASE_URL` is not set):
 *    Zero database, zero login wall, zero billing limits. Drop any provider
 *    API keys (or `AI_GATEWAY_API_KEY`) into `.env.local` and chat with all
 *    models immediately. Conversations stay in browser localStorage.
 *
 * 2. `saas` (active when `DATABASE_URL` is set, or `ROUTER_MODE=saas`):
 *    Full multi-user deployment with Postgres, accounts, encrypted chat sync,
 *    metered allowances, admin console, and Paddle/Stripe billing.
 */
export type AppMode = "self-hosted" | "saas";

export function getAppMode(env: NodeJS.ProcessEnv = process.env): AppMode {
  const explicit = env.ROUTER_MODE?.trim().toLowerCase();
  if (explicit === "self-hosted" || explicit === "personal" || explicit === "local") {
    return "self-hosted";
  }
  if (explicit === "saas") return "saas";
  return env.DATABASE_URL?.trim() ? "saas" : "self-hosted";
}

export function isSelfHosted(env: NodeJS.ProcessEnv = process.env): boolean {
  return getAppMode(env) === "self-hosted";
}
