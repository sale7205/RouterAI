import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { passwordProblem, hashPassword, verifyPassword } from "@/lib/server/account/password";
import { isTokenShaped } from "@/lib/server/account/tokens";
import { safeNextPath } from "@/lib/safe-redirect";
import {
  escapeHtml,
  passwordResetEmail,
  tokenLink,
  verificationEmail,
} from "@/lib/server/email/templates";

describe("safeNextPath", () => {
  it("keeps same-site paths", () => {
    assert.equal(safeNextPath("/account"), "/account");
    assert.equal(safeNextPath("/admin/users/abc?x=1"), "/admin/users/abc?x=1");
  });

  it("rejects anything a browser would read as another host", () => {
    for (const evil of [
      "//evil.example",
      "/\\evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "/\t/evil.example",
      "/\n/evil.example",
      "",
      null,
      undefined,
    ]) {
      assert.equal(safeNextPath(evil as string), "/chat", String(evil));
    }
  });
});

describe("passwords", () => {
  it("hashes with a fresh salt and verifies", async () => {
    const a = await hashPassword("correct horse battery staple");
    const b = await hashPassword("correct horse battery staple");
    assert.notEqual(a, b);
    assert.equal(await verifyPassword("correct horse battery staple", a), true);
    assert.equal(await verifyPassword("wrong horse battery staple", a), false);
  });

  it("refuses short and common passwords", () => {
    assert.ok(passwordProblem("short"));
    assert.ok(passwordProblem("password12345"));
    assert.ok(passwordProblem("aaaaaaaaaaaa"));
    assert.equal(passwordProblem("a long and unusual passphrase"), null);
  });
});

describe("email tokens", () => {
  it("accepts only the shape this app issues", () => {
    assert.equal(isTokenShaped("A".repeat(43)), true);
    assert.equal(isTokenShaped("A".repeat(42)), false);
    assert.equal(isTokenShaped("A".repeat(42) + "/"), false);
    assert.equal(isTokenShaped(42), false);
  });
});

describe("email templates", () => {
  it("escapes HTML in user-supplied values", () => {
    assert.equal(escapeHtml(`<img src=x onerror="a">&'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
    const mail = verificationEmail(`<script>alert(1)</script>`, "A".repeat(43));
    assert.equal(mail.html.includes("<script>"), false);
    assert.ok(mail.html.includes("&lt;script&gt;"));
  });

  it("puts the token in the URL fragment, built from APP_URL", () => {
    process.env.APP_URL = "https://router.example.com";
    const link = tokenLink("/reset-password", "B".repeat(43));
    assert.equal(link, `https://router.example.com/reset-password#token=${"B".repeat(43)}`);
    const mail = passwordResetEmail(null, "B".repeat(43));
    assert.ok(mail.text.includes("#token="));
    assert.equal(mail.text.includes("?token="), false);
  });
});
