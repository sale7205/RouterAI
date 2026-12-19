import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergeChats } from "@/hooks/chatSync";
import { getPlan } from "@/lib/billing/plans";
import { defaultModelForProviders, defaultModelForTiers, planCoversModel } from "@/lib/models";
import { auditConfig } from "@/lib/server/config";
import { getAppMode, isSelfHosted } from "@/lib/server/mode";
import type { Chat } from "@/lib/types";

function chat(id: string, updatedAt: number, messages = 1): Chat {
  return {
    id,
    title: id,
    modelId: "gpt-5-mini",
    createdAt: 0,
    updatedAt,
    messages: Array.from({ length: messages }, (_, i) => ({
      id: `${id}-${i}`,
      role: "user" as const,
      content: "hi",
      createdAt: 0,
    })),
  };
}

describe("default model", () => {
  it("starts every plan on a model that plan covers", () => {
    for (const planId of ["free", "starter", "pro", "max"]) {
      const plan = getPlan(planId);
      const model = defaultModelForTiers(plan.tiers);
      assert.equal(planCoversModel(plan.tiers, model), true, `${planId} → ${model}`);
    }
  });

  it("keeps the flagship default for plans that include it", () => {
    assert.equal(defaultModelForTiers(getPlan("pro").tiers), "claude-sonnet-5-5");
  });

  it("picks a configured provider model in self-hosted mode", () => {
    assert.equal(defaultModelForProviders(["openai"]), "gpt-6.2-sol");
    assert.equal(defaultModelForProviders(["google"]), "gemini-4-neon");
    assert.equal(defaultModelForProviders(["deepseek"]), "deepseek-v4-pro");
    assert.equal(defaultModelForProviders(["xai"]), "grok-4.7");
    assert.equal(defaultModelForProviders([]), "claude-sonnet-5-5");
  });
});

describe("deployment mode", () => {
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

  it("defaults to self-hosted when DATABASE_URL is absent", () => {
    assert.equal(getAppMode(env({})), "self-hosted");
    assert.equal(isSelfHosted(env({})), true);
  });

  it("switches to saas when DATABASE_URL is configured unless overridden", () => {
    assert.equal(getAppMode(env({ DATABASE_URL: "postgresql://localhost/router" })), "saas");
    assert.equal(
      getAppMode(env({ DATABASE_URL: "postgresql://localhost/router", ROUTER_MODE: "self-hosted" })),
      "self-hosted",
    );
    assert.equal(getAppMode(env({ ROUTER_MODE: "saas" })), "saas");
  });

  it("audits self-hosted mode without requiring DATABASE_URL", () => {
    const ok = auditConfig(env({ OPENAI_API_KEY: "sk-test" }));
    assert.deepEqual(ok.errors, []);
    assert.deepEqual(ok.warnings, []);

    const missingKeys = auditConfig(env({}));
    assert.deepEqual(missingKeys.errors, []);
    assert.ok(missingKeys.warnings.some((w) => w.includes("No model access")));
  });
});

describe("mergeChats", () => {
  it("keeps the newer copy and uploads local-only or newer chats", () => {
    const { merged, toUpload } = mergeChats(
      [chat("a", 5), chat("b", 1), chat("c", 9)],
      [chat("a", 3), chat("b", 4)],
      [],
    );
    assert.deepEqual(
      merged.map((c) => [c.id, c.updatedAt]),
      [["c", 9], ["a", 5], ["b", 4]],
    );
    assert.deepEqual(toUpload.map((c) => c.id).sort(), ["a", "c"]);
  });

  it("drops chats deleted on another device and never uploads empty ones", () => {
    const { merged, toUpload } = mergeChats([chat("gone", 50), chat("blank", 60, 0)], [], ["gone"]);
    assert.deepEqual(merged, []);
    assert.deepEqual(toUpload, []);
  });
});

describe("auditConfig", () => {
  const base = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://u:p@db.example.com:5432/router?sslmode=require",
    APP_URL: "https://router.example.com",
    ALLOWED_HOSTS: "router.example.com",
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    RESEND_API_KEY: "re_x",
    TURNSTILE_SITE_KEY: "site",
    TURNSTILE_SECRET_KEY: "secret",
    AI_GATEWAY_API_KEY: "gateway-key",
  } as unknown as NodeJS.ProcessEnv;

  it("passes a complete production config", () => {
    const report = auditConfig(base);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
  });

  it("flags a remote database connection with TLS switched off", () => {
    const report = auditConfig({ ...base, DATABASE_URL: "postgresql://u:p@db.example.com/router?sslmode=disable" });
    assert.ok(report.warnings.some((w) => w.includes("sslmode")));
    assert.deepEqual(
      auditConfig({ ...base, DATABASE_URL: "postgresql://u:p@db.example.com/router" }).warnings,
      [],
    );
  });

  it("refuses to start with a malformed encryption key", () => {
    const report = auditConfig({ ...base, APP_ENCRYPTION_KEY: "not-a-key" });
    assert.ok(report.errors.some((e) => e.includes("APP_ENCRYPTION_KEY")));
  });

  it("requires a webhook secret alongside a Stripe key", () => {
    const report = auditConfig({ ...base, STRIPE_SECRET_KEY: "sk_live_x" });
    assert.ok(report.errors.some((e) => e.includes("STRIPE_WEBHOOK_SECRET")));
  });

  it("requires both Turnstile keys or neither", () => {
    const report = auditConfig({ ...base, TURNSTILE_SECRET_KEY: "" });
    assert.ok(report.errors.some((e) => e.includes("TURNSTILE")));
  });

  it("warns when no model access is configured", () => {
    const report = auditConfig({ ...base, AI_GATEWAY_API_KEY: "" });
    assert.ok(report.warnings.some((w) => w.includes("No model access")));
  });

  it("counts Vercel BotID as bot protection", () => {
    const noTurnstile = { ...base, TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET_KEY: "" };
    assert.ok(auditConfig(noTurnstile).warnings.some((w) => w.includes("bot protection")));
    assert.ok(!auditConfig({ ...noTurnstile, VERCEL: "1" }).warnings.some((w) => w.includes("bot protection")));
  });

  it("rejects a short cron secret", () => {
    const report = auditConfig({ ...base, CRON_SECRET: "short" });
    assert.ok(report.errors.some((e) => e.includes("CRON_SECRET")));
  });
});
