import { PROVIDERS, PROVIDER_IDS } from "@/lib/models";
import { parseRootKey } from "./crypto";
import { isSelfHosted } from "./mode";

/**
 * Start-up configuration audit. Run once when the server boots (see
 * src/instrumentation.ts) so a misconfigured deployment says so in its logs
 * instead of failing later on a customer's request.
 *
 * Errors stop a production server from starting; warnings are logged.
 */
export interface ConfigReport {
  errors: string[];
  warnings: string[];
}

function isLocalHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
}

export function auditConfig(env: NodeJS.ProcessEnv = process.env): ConfigReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === "production";
  const selfHosted = isSelfHosted(env);

  // --- Database (SaaS mode only) -------------------------------------------
  if (!selfHosted) {
    const databaseUrl = env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      errors.push("DATABASE_URL is not set.");
    } else {
      try {
        const url = new URL(databaseUrl);
        // Remote connections use verified TLS (src/lib/db.ts) unless the URL
        // explicitly turns it off.
        if (!isLocalHost(url.hostname) && url.searchParams.get("sslmode") === "disable") {
          warnings.push(
            "DATABASE_URL sets sslmode=disable for a remote host: database traffic is not encrypted.",
          );
        }
      } catch {
        errors.push("DATABASE_URL is not a valid connection URL.");
      }
    }

    // --- Encryption --------------------------------------------------------
    const key = env.APP_ENCRYPTION_KEY?.trim();
    if (key) {
      try {
        parseRootKey(key);
      } catch (error) {
        errors.push((error as Error).message);
      }
    } else {
      warnings.push(
        "APP_ENCRYPTION_KEY is not set: chat history stays in the browser only and is not synced.",
      );
    }
    for (const previous of (env.APP_ENCRYPTION_KEY_PREVIOUS ?? "").split(",").map((v) => v.trim()).filter(Boolean)) {
      try {
        parseRootKey(previous, "APP_ENCRYPTION_KEY_PREVIOUS");
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
  }

  // --- Public URL ----------------------------------------------------------
  const appUrl = env.APP_URL?.trim();
  if (!appUrl && !selfHosted) {
    warnings.push(
      "APP_URL is not set; links in emails will point at http://localhost:3000.",
    );
  } else if (appUrl) {
    try {
      const url = new URL(appUrl);
      if (production && url.protocol !== "https:" && !isLocalHost(url.hostname)) {
        warnings.push("APP_URL is not https. Session cookies will not be marked Secure for that origin.");
      }
    } catch {
      errors.push("APP_URL is not a valid URL.");
    }
  }

  if (production && appUrl && !env.ALLOWED_HOSTS?.trim() && !env.VERCEL_URL) {
    try {
      const host = new URL(appUrl).hostname;
      if (!isLocalHost(host)) {
        warnings.push(`ALLOWED_HOSTS is not set; requests for ${host} will be refused. Set ALLOWED_HOSTS=${host}.`);
      }
    } catch {
      // Already reported above.
    }
  }

  // --- Model access ----------------------------------------------------------
  const providerKeys = PROVIDER_IDS.map((id) => PROVIDERS[id].envVar).filter((name) =>
    env[name]?.trim(),
  );
  const gateway = Boolean(env.AI_GATEWAY_API_KEY?.trim() || env.VERCEL === "1" || env.VERCEL_OIDC_TOKEN?.trim());
  const mode = env.MODEL_ACCESS?.trim().toLowerCase();
  if (mode && mode !== "gateway" && mode !== "direct") {
    errors.push("MODEL_ACCESS must be `gateway` or `direct`.");
  }
  if (mode === "gateway" && !gateway) {
    warnings.push(
      "MODEL_ACCESS=gateway but there is no AI_GATEWAY_API_KEY and this is not a Vercel deployment; every chat will fail.",
    );
  }
  if (mode !== "gateway" && !gateway && providerKeys.length === 0) {
    warnings.push(
      "No model access configured: add one or more provider keys (ANTHROPIC_API_KEY, OPENAI_API_KEY, GOOGLE_API_KEY, DEEPSEEK_API_KEY, etc.) to .env.local, or set AI_GATEWAY_API_KEY.",
    );
  }

  if (selfHosted) {
    return { errors, warnings };
  }

  // --- Abuse controls ------------------------------------------------------
  if (production && !env.RESEND_API_KEY?.trim()) {
    warnings.push(
      "RESEND_API_KEY is not set: no verification or password-reset email can be sent, and new accounts are not required to verify their address.",
    );
  }
  // On Vercel, BotID screens sign-up, sign-in, reset, chat and checkout with
  // no configuration; elsewhere Turnstile is the bot check.
  const botId = env.VERCEL === "1" && env.BOTID?.trim().toLowerCase() !== "off";
  if (production && !botId && !env.TURNSTILE_SECRET_KEY?.trim()) {
    warnings.push("No bot protection: deploy on Vercel (BotID) or set the Turnstile keys.");
  }
  if (Boolean(env.TURNSTILE_SITE_KEY?.trim()) !== Boolean(env.TURNSTILE_SECRET_KEY?.trim())) {
    errors.push("Set both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY, or neither.");
  }
  if (env.EMAIL_FROM?.trim() && !/<?[^\s@<>]+@[^\s@<>]+>?$/.test(env.EMAIL_FROM.trim())) {
    errors.push("EMAIL_FROM must be an address, e.g. `Router <hello@example.com>`.");
  }

  // --- Payments ------------------------------------------------------------
  const paddleKey = env.PADDLE_API_KEY?.trim();
  if (paddleKey || env.PADDLE_CLIENT_TOKEN?.trim()) {
    if (!paddleKey || !env.PADDLE_CLIENT_TOKEN?.trim()) {
      errors.push("Set both PADDLE_API_KEY and PADDLE_CLIENT_TOKEN.");
    }
    if (!env.PADDLE_WEBHOOK_SECRET?.trim()) {
      errors.push("PADDLE_API_KEY is set but PADDLE_WEBHOOK_SECRET is not; paid plans could never be applied.");
    }
    for (const plan of ["STARTER", "PRO", "MAX"]) {
      if (!env[`PADDLE_PRICE_${plan}`]?.trim()) warnings.push(`PADDLE_PRICE_${plan} is not set; that plan cannot be bought.`);
    }
    if (!env.PADDLE_TOPUP_PRODUCT_ID?.trim()) warnings.push("PADDLE_TOPUP_PRODUCT_ID is not set; top-ups cannot be bought.");
    const sandboxKey = paddleKey?.startsWith("pdl_sdbx_");
    const sandboxToken = env.PADDLE_CLIENT_TOKEN?.trim().startsWith("test_");
    if (paddleKey && env.PADDLE_CLIENT_TOKEN?.trim() && sandboxKey !== sandboxToken) {
      errors.push("PADDLE_API_KEY and PADDLE_CLIENT_TOKEN are from different environments (sandbox vs live).");
    }
    if (production && sandboxKey) warnings.push("PADDLE_API_KEY is a sandbox key in production.");
  }
  if (env.STRIPE_SECRET_KEY?.trim() && !env.STRIPE_WEBHOOK_SECRET?.trim()) {
    errors.push("STRIPE_SECRET_KEY is set but STRIPE_WEBHOOK_SECRET is not; paid plans could never be applied.");
  }
  if (production && env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_")) {
    warnings.push("STRIPE_SECRET_KEY is a test key in production.");
  }

  if (env.CRON_SECRET !== undefined && env.CRON_SECRET.trim().length < 32) {
    errors.push("CRON_SECRET must be at least 32 characters.");
  }

  return { errors, warnings };
}
