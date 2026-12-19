import { prisma } from "@/lib/db";
import { pseudonymise } from "./crypto";
import { HttpError } from "./http";
import { logWarning } from "./monitoring";

/**
 * Rate limiting shared by every instance of the app, stored in Postgres.
 *
 * The app forwards requests that cost the operator real money, so an
 * unthrottled endpoint is a billing vulnerability as much as a DoS one. Counts
 * are fixed one-window counters kept in the `RateLimitCounter` table and bumped
 * with a single atomic `INSERT … ON CONFLICT DO UPDATE`, so ten serverless
 * instances see one shared count instead of ten private ones.
 *
 * Counter keys are an HMAC of rule + caller + window, so the table never holds
 * a raw IP address or email.
 *
 * If the database cannot be reached, limits fall back to a per-process memory
 * store rather than switching off — weaker, but never zero. Set
 * RATE_LIMIT_STORE=memory to use only the memory store (single instance, tests).
 */

export interface LimitRule {
  name: string;
  limit: number;
  windowMs: number;
}

interface HitResult {
  count: number;
  resetAt: number;
}

interface Store {
  hit(key: string, windowMs: number, now: number): Promise<HitResult>;
}

const MINUTE = 60_000;

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export const RULES = {
  chat: { name: "chat", limit: envInt("RATE_LIMIT_CHAT", 30), windowMs: MINUTE },
  status: { name: "status", limit: 120, windowMs: MINUTE },
  // Sign-in is where a password can be guessed: tight per address, and a
  // separate per-email budget (below) stops one account being attacked from
  // many addresses at once.
  login: { name: "login", limit: 10, windowMs: MINUTE },
  loginPerEmail: { name: "login-email", limit: 10, windowMs: 15 * MINUTE },
  register: { name: "register", limit: 5, windowMs: MINUTE },
  billing: { name: "billing", limit: 20, windowMs: MINUTE },
  // Anything that sends an email is limited hard: each one costs money and an
  // unthrottled form is a way to spam someone's inbox from our domain.
  emailSend: { name: "email-send", limit: 5, windowMs: 15 * MINUTE },
  emailPerRecipient: { name: "email-recipient", limit: 3, windowMs: 60 * MINUTE },
  tokenRedeem: { name: "token-redeem", limit: 10, windowMs: 15 * MINUTE },
  chatSync: { name: "chat-sync", limit: 240, windowMs: MINUTE },
  admin: { name: "admin", limit: 60, windowMs: MINUTE },
} satisfies Record<string, LimitRule>;

/**
 * Absolute ceiling across all callers for a rule, on top of the per-caller
 * one. It is what bounds spend when per-caller identity is unreliable.
 */
const GLOBAL_MULTIPLIER = envInt("RATE_LIMIT_GLOBAL_MULTIPLIER", 2);

// --- Stores -----------------------------------------------------------------

const MAX_MEMORY_KEYS = 10_000;

class MemoryStore implements Store {
  private buckets = new Map<string, HitResult>();

  async hit(key: string, windowMs: number, now: number): Promise<HitResult> {
    if (this.buckets.size >= MAX_MEMORY_KEYS) this.sweep(now);
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const fresh = { count: 1, resetAt: windowEnd(now, windowMs) };
      this.buckets.set(key, fresh);
      return fresh;
    }
    existing.count += 1;
    return existing;
  }

  private sweep(now: number) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    // Still full of live keys: drop the oldest quarter rather than grow.
    if (this.buckets.size >= MAX_MEMORY_KEYS) {
      const drop = Math.ceil(MAX_MEMORY_KEYS / 4);
      for (const key of [...this.buckets.keys()].slice(0, drop)) this.buckets.delete(key);
    }
  }

  clear() {
    this.buckets.clear();
  }
}

class PostgresStore implements Store {
  async hit(key: string, windowMs: number, now: number): Promise<HitResult> {
    const resetAt = windowEnd(now, windowMs);
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimitCounter" ("key", "count", "expiresAt")
      VALUES (${key}, 1, ${new Date(resetAt)})
      ON CONFLICT ("key") DO UPDATE SET "count" = "RateLimitCounter"."count" + 1
      RETURNING "count"
    `;

    // Expired rows are useless; clear a few now and then so the table stays
    // small even if the cleanup cron is never scheduled.
    if (Math.random() < 0.01) {
      void prisma.rateLimitCounter
        .deleteMany({ where: { expiresAt: { lt: new Date(now) } } })
        .catch(() => {});
    }

    return { count: Number(rows[0]?.count ?? 1), resetAt };
  }
}

function windowEnd(now: number, windowMs: number): number {
  return (Math.floor(now / windowMs) + 1) * windowMs;
}

const memory = new MemoryStore();
const postgres = new PostgresStore();
let lastFallbackWarning = 0;

function postgresStoreEnabled(): boolean {
  if (process.env.RATE_LIMIT_STORE === "memory") return false;
  return Boolean(process.env.DATABASE_URL?.trim());
}

async function hit(rawKey: string, rule: LimitRule): Promise<HitResult> {
  const now = Date.now();
  const windowStart = Math.floor(now / rule.windowMs);
  // The window index is part of the key, so each window starts from zero.
  const key = pseudonymise(`${rule.name}|${rawKey}|${rule.windowMs}|${windowStart}`);

  if (postgresStoreEnabled()) {
    try {
      return await postgres.hit(key, rule.windowMs, now);
    } catch (error) {
      if (now - lastFallbackWarning > MINUTE) {
        lastFallbackWarning = now;
        logWarning(
          `Rate limit store unavailable, using per-process limits: ${(error as Error).message}`,
        );
      }
    }
  }
  return memory.hit(key, rule.windowMs, now);
}

// --- Caller identity ---------------------------------------------------------

/**
 * `x-forwarded-for` is trusted only when the operator says the app runs behind
 * a proxy; otherwise a client could mint a fresh identity per request and walk
 * straight past the per-client limit.
 *
 * Even then, only the hops your own infrastructure appended are trustworthy:
 * the list is client-prefixable, so the *leftmost* entry is whatever the caller
 * claimed. TRUST_PROXY_HOPS says how many proxies sit in front of this app
 * (default 1), and the address is read that many places from the right.
 */
export function clientKey(request: Request): string {
  if (process.env.TRUST_PROXY_HEADERS !== "true") return "shared";

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = Math.max(1, Number(process.env.TRUST_PROXY_HOPS ?? 1));
    const parts = forwarded
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const index = parts.length - hops;
    // A list shorter than the configured hop count means the header did not
    // come from the expected proxy chain; fall back to the shared bucket
    // rather than trusting a caller-supplied value.
    if (index >= 0 && parts[index]) return parts[index];
    return "shared";
  }

  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return "shared";
}

function limited(resetAt: number): HttpError {
  const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return new HttpError(
    `Too many requests. Try again in ${retryAfter}s.`,
    429,
    "rate_limited",
    { "Retry-After": String(retryAfter) },
  );
}

/** Throws HttpError(429) when either the per-client or global limit is spent. */
export async function enforceRateLimit(request: Request, rule: LimitRule): Promise<void> {
  const client = await hit(`ip:${clientKey(request)}`, rule);
  if (client.count > rule.limit) throw limited(client.resetAt);

  const global = await hit("__global__", rule);
  if (global.count > rule.limit * GLOBAL_MULTIPLIER) throw limited(global.resetAt);
}

/**
 * A limit keyed on something other than the caller's address — an account id,
 * or the email being signed in to or written to.
 */
export async function enforceSubjectLimit(subject: string, rule: LimitRule): Promise<void> {
  const result = await hit(`subject:${subject.toLowerCase()}`, rule);
  if (result.count > rule.limit) throw limited(result.resetAt);
}

/**
 * A per-account limit, sized by plan. The per-IP rule still applies: this one
 * stops a single subscriber hammering the service from many addresses.
 */
export function perUserRule(requestsPerMinute: number): LimitRule {
  return { name: "user-chat", limit: Math.max(1, requestsPerMinute), windowMs: MINUTE };
}

/** Test seam: drop the in-memory counters. */
export function resetRateLimits(): void {
  memory.clear();
}
