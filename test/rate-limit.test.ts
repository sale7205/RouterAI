import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { HttpError } from "@/lib/server/http";
import {
  clientKey,
  enforceRateLimit,
  enforceSubjectLimit,
  resetRateLimits,
} from "@/lib/server/rate-limit";

// test/setup.ts selects the memory store; the Postgres store is exercised by
// the security suite against a running server.

const rule = { name: "test", limit: 3, windowMs: 60_000 };

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/x", { headers });
}

afterEach(() => {
  resetRateLimits();
  delete process.env.TRUST_PROXY_HEADERS;
});

describe("rate limiting", () => {
  it("allows up to the limit, then answers 429 with Retry-After", async () => {
    for (let i = 0; i < 3; i += 1) await enforceRateLimit(request(), rule);
    await assert.rejects(enforceRateLimit(request(), rule), (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 429);
      assert.ok(Number(error.headers?.["Retry-After"]) >= 1);
      return true;
    });
  });

  it("keeps separate budgets per subject", async () => {
    for (let i = 0; i < 3; i += 1) await enforceSubjectLimit("alice@example.com", rule);
    await assert.rejects(enforceSubjectLimit("ALICE@example.com", rule));
    await enforceSubjectLimit("bob@example.com", rule);
  });

  it("ignores x-forwarded-for unless the operator trusts a proxy", () => {
    assert.equal(clientKey(request({ "x-forwarded-for": "1.2.3.4" })), "shared");
    process.env.TRUST_PROXY_HEADERS = "true";
    // The rightmost hop is the one our proxy appended; the left is the caller's claim.
    assert.equal(clientKey(request({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" })), "1.2.3.4");
  });
});
