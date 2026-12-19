import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODEL_RATES } from "@/lib/billing/rate-card";
import { MODELS } from "@/lib/models";
import { gatewayEnabled } from "@/lib/server/gateway";

describe("model catalogue", () => {
  it("prices every model and gives each a gateway id", () => {
    for (const model of MODELS) {
      assert.ok(MODEL_RATES[model.id], `${model.id} has no rate`);
      assert.match(model.gatewayId ?? "", /^[a-z0-9-]+\/[a-z0-9.-]+$/, `${model.id} gateway id`);
    }
  });

  it("has no rates for models that are no longer offered", () => {
    const ids = new Set(MODELS.map((m) => m.id));
    for (const id of Object.keys(MODEL_RATES)) assert.ok(ids.has(id), `${id} is priced but not offered`);
  });
});

describe("gatewayEnabled", () => {
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

  it("is on with a gateway key or on Vercel without direct keys", () => {
    assert.equal(gatewayEnabled(env({ AI_GATEWAY_API_KEY: "k" })), true);
    assert.equal(gatewayEnabled(env({ VERCEL: "1" })), true);
    assert.equal(gatewayEnabled(env({ VERCEL: "1", OPENAI_API_KEY: "sk-x" })), false);
    assert.equal(gatewayEnabled(env({})), false);
  });

  it("can be forced either way", () => {
    assert.equal(gatewayEnabled(env({ VERCEL: "1", MODEL_ACCESS: "direct" })), false);
    assert.equal(gatewayEnabled(env({ MODEL_ACCESS: "gateway" })), true);
  });
});

describe("botIdActive", () => {
  it("is on only for Vercel deployments, and can be switched off", async () => {
    const { botIdActive } = await import("@/lib/server/botid");
    const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
    assert.equal(botIdActive(env({ VERCEL: "1" })), true);
    assert.equal(botIdActive(env({})), false);
    assert.equal(botIdActive(env({ VERCEL: "1", BOTID: "off" })), false);
  });
});
