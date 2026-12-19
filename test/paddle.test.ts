import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { PLANS, getPlan } from "@/lib/billing/plans";
import {
  paddleEnvironment,
  planIdForPaddlePrice,
  verifyPaddleSignature,
} from "@/lib/server/billing/paddle";
import { billingProvider } from "@/lib/server/billing/provider";

const SECRET = "pdl_ntfset_test_secret";
const body = JSON.stringify({ event_id: "evt_1", event_type: "transaction.completed", data: {} });
const sign = (ts: number, payload = body, secret = SECRET) =>
  createHmac("sha256", secret).update(`${ts}:${payload}`).digest("hex");

describe("Paddle webhook signatures", () => {
  const now = 1_800_000_000;

  it("accepts a correct, fresh signature", () => {
    assert.equal(verifyPaddleSignature(body, `ts=${now};h1=${sign(now)}`, SECRET, now), true);
  });

  it("accepts any of several h1 values during secret rotation", () => {
    const header = `ts=${now};h1=${sign(now, body, "old-secret")};h1=${sign(now)}`;
    assert.equal(verifyPaddleSignature(body, header, SECRET, now), true);
  });

  it("refuses a tampered body, a wrong secret, or a missing header", () => {
    assert.equal(verifyPaddleSignature(body + " ", `ts=${now};h1=${sign(now)}`, SECRET, now), false);
    assert.equal(verifyPaddleSignature(body, `ts=${now};h1=${sign(now, body, "nope")}`, SECRET, now), false);
    assert.equal(verifyPaddleSignature(body, null, SECRET, now), false);
    assert.equal(verifyPaddleSignature(body, `ts=${now}`, SECRET, now), false);
  });

  it("refuses a replay with an old timestamp, even if correctly signed", () => {
    const old = now - 3_600;
    assert.equal(verifyPaddleSignature(body, `ts=${old};h1=${sign(old)}`, SECRET, now), false);
  });

  it("refuses a signature moved to another timestamp", () => {
    assert.equal(verifyPaddleSignature(body, `ts=${now + 1};h1=${sign(now)}`, SECRET, now + 1), false);
  });
});

describe("billing configuration", () => {
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

  it("prefers Paddle when it is configured", () => {
    assert.equal(billingProvider(env({ PADDLE_API_KEY: "k", PADDLE_CLIENT_TOKEN: "t", STRIPE_SECRET_KEY: "s" })), "paddle");
    assert.equal(billingProvider(env({ STRIPE_SECRET_KEY: "s" })), "stripe");
    assert.equal(billingProvider(env({})), null);
    assert.equal(billingProvider(env({ BILLING_PROVIDER: "stripe", PADDLE_API_KEY: "k", PADDLE_CLIENT_TOKEN: "t", STRIPE_SECRET_KEY: "s" })), "stripe");
  });

  it("derives the environment from the key unless told", () => {
    assert.equal(paddleEnvironment(env({ PADDLE_API_KEY: "pdl_sdbx_apikey_x" })), "sandbox");
    assert.equal(paddleEnvironment(env({ PADDLE_API_KEY: "pdl_live_apikey_x" })), "production");
    assert.equal(paddleEnvironment(env({ PADDLE_API_KEY: "pdl_live_apikey_x", PADDLE_ENVIRONMENT: "sandbox" })), "sandbox");
  });

  it("maps a Paddle price back to its plan", () => {
    process.env.PADDLE_PRICE_PRO = "pri_pro123";
    assert.equal(planIdForPaddlePrice("pri_pro123", PLANS), getPlan("pro").id);
    assert.equal(planIdForPaddlePrice("pri_unknown", PLANS), null);
    delete process.env.PADDLE_PRICE_PRO;
  });
});
