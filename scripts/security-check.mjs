#!/usr/bin/env node
/**
 * Security regression suite.
 *
 * Every case here is a vulnerability that was found by probing a running
 * instance and then patched — the suite exists so a future change cannot
 * quietly reopen one. It talks HTTP only, so run it against a built server:
 *
 *   npm run build
 *   OPENAI_API_KEY=x npm start &
 *   npm run security:check
 *
 * Use BASE_URL to point it elsewhere. Cases that need a provider key are
 * skipped automatically when none is configured.
 */
import net from "node:net";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  \u001b[32mPASS\u001b[0m  ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  \u001b[31mFAIL\u001b[0m  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/**
 * Sends a request over a raw socket so the Host header can actually be forged.
 * `fetch` silently drops a caller-supplied Host, which would make the DNS
 * rebinding check below pass for the wrong reason.
 */
function rawPost(path, { host, headers = {}, body = "", method = "POST" }) {
  const target = new URL(BASE);
  const lines = [
    `${method} ${path} HTTP/1.1`,
    `Host: ${host}`,
    "Content-Type: application/json",
    ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`),
    `Content-Length: ${Buffer.byteLength(body)}`,
    "Connection: close",
    "",
    body,
  ];

  return new Promise((resolve, reject) => {
    const socket = net.connect(
      Number(target.port || 80),
      target.hostname,
      () => socket.write(lines.join("\r\n")),
    );
    let raw = "";
    socket.setTimeout(10_000, () => {
      socket.destroy();
      reject(new Error("raw request timed out"));
    });
    socket.on("data", (chunk) => (raw += chunk));
    socket.on("error", reject);
    socket.on("close", () => {
      const status = Number(raw.split(" ")[1] ?? 0);
      const payload = raw.slice(raw.indexOf("\r\n\r\n") + 4);
      let parsed = null;
      try {
        parsed = JSON.parse(payload.replace(/^[0-9a-f]+\r\n/i, "").split("\r\n")[0]);
      } catch {
        // Streaming or non-JSON body; status alone is enough for these checks.
      }
      resolve({ status, body: parsed, raw: payload });
    });
  });
}

/** Session cookie for the probe account, set up in `signIn()` below. */
let cookie = "";
let probeEmail = "";
let probeUserId = "";

const post = (path, { body, headers = {}, authed = false } = {}) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authed && cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body ?? {}),
  });

/**
 * Registers a throwaway account so the cross-origin checks run in the state
 * that matters: signed in. Against an anonymous caller every request is
 * refused by authentication first, which would make the CSRF guard look
 * effective even if it had been deleted.
 */
async function registerAccount() {
  const email = `security-probe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.invalid`;
  const password = `probe ${Math.random().toString(36).slice(2)} passphrase`;
  const response = await post("/api/auth/register", {
    body: { email, password },
    headers: { Origin: BASE },
  });
  const setCookie = response.headers.get("set-cookie") ?? "";
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, email, id: data?.user?.id ?? "", cookie: setCookie.split(";")[0] };
}

async function signIn() {
  const account = await registerAccount();
  cookie = account.cookie;
  probeEmail = account.email;
  probeUserId = account.id;
  return account.ok && Boolean(cookie);
}

/**
 * Checks that need to look at the database directly: that what is stored is
 * actually encrypted, that the tables refuse writes the app must never make,
 * and that the admin console works for a real admin (the role can only be
 * granted outside the web app, so it is set here with SQL).
 */
async function databaseChecks({ canary, chatId, syncOn, other }) {
  console.log("\nDatabase");
  const { default: pg } = await import("pg");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    if (syncOn) {
      const { rows } = await db.query(
        'SELECT "ciphertext" FROM "Conversation" WHERE "userId" = $1 AND "id" = $2',
        [probeUserId, chatId],
      );
      const blob = rows[0]?.ciphertext;
      check(
        "saved chats are encrypted at rest (no plaintext in the row)",
        Buffer.isBuffer(blob) && blob.length > 0 && !blob.includes(Buffer.from(canary)),
      );
    }

    const { rows: counters } = await db.query('SELECT "key" FROM "RateLimitCounter" LIMIT 500');
    check(
      "rate-limit counters store no raw addresses or emails",
      counters.length > 0 &&
        counters.every(({ key }) => !/127\.0\.0\.1|example|shared|@/.test(key)),
      `${counters.length} rows`,
    );

    let negativeRefused = false;
    try {
      await db.query('UPDATE "User" SET "balanceMicroUsd" = -1 WHERE "id" = $1', [probeUserId]);
    } catch {
      negativeRefused = true;
    }
    check("the database refuses a negative balance", negativeRefused);

    // Promote the probe account, as `npm run admin -- grant` would.
    await db.query('UPDATE "User" SET "role" = \'ADMIN\' WHERE "id" = $1', [probeUserId]);

    const adminPage = await fetch(`${BASE}/admin`, { headers: { Cookie: cookie }, redirect: "manual" });
    check("an admin can open /admin", adminPage.status === 200, `got ${adminPage.status}`);

    const crossSite = await post(`/api/admin/users/${other.id}`, {
      authed: true,
      body: { action: "disable", note: "security probe" },
      headers: { Origin: "https://evil.example" },
    });
    check("cross-origin admin action is refused", crossSite.status === 403, `got ${crossSite.status}`);

    const tooMuch = await post(`/api/admin/users/${other.id}`, {
      authed: true,
      body: { action: "adjust_credit", amountUsd: 1_000_000, note: "security probe" },
      headers: { Origin: BASE },
    });
    check("an oversized credit adjustment is refused", tooMuch.status === 400, `got ${tooMuch.status}`);

    const disable = await post(`/api/admin/users/${other.id}`, {
      authed: true,
      body: { action: "disable", note: "security probe" },
      headers: { Origin: BASE },
    });
    check("an admin can disable an account", disable.ok, `got ${disable.status}`);

    const disabledMe = await (await fetch(`${BASE}/api/me`, { headers: { Cookie: other.cookie } })).json();
    check("a disabled account is signed out at once", disabledMe.signedIn === false);

    const { rows: trail } = await db.query(
      'SELECT "id" FROM "AuditLog" WHERE "targetUserId" = $1 AND "action" = \'user.disabled\'',
      [other.id],
    );
    check("the admin action is in the audit log", trail.length === 1);

    let tamperRefused = 0;
    for (const sql of [
      'UPDATE "AuditLog" SET "action" = \'nothing happened\' WHERE "id" = $1',
      'DELETE FROM "AuditLog" WHERE "id" = $1',
    ]) {
      try {
        await db.query(sql, [trail[0]?.id]);
      } catch {
        tamperRefused += 1;
      }
    }
    check("the audit log cannot be edited or deleted", tamperRefused === 2);
  } finally {
    // Leave no admin behind, whatever happened above.
    await db.query('UPDATE "User" SET "role" = \'USER\' WHERE "id" = $1', [probeUserId]).catch(() => {});
    await db.end();
  }
}

const chatBody = {
  modelId: "gpt-4o",
  messages: [{ role: "user", content: "security check" }],
};

async function main() {
  console.log(`\nSecurity checks against ${BASE}\n`);

  // --- Authentication ------------------------------------------------------
  // Every paid path must refuse an anonymous caller, because each one either
  // spends money or exposes another account's data.
  console.log("Authentication");
  for (const [label, path, body] of [
    ["chat", "/api/chat", chatBody],
    ["account summary", "/api/me", null],
    ["checkout", "/api/billing/checkout", { planId: "pro" }],
    ["billing portal", "/api/billing/portal", {}],
  ]) {
    const response = body
      ? await post(path, { body, headers: { Origin: BASE } })
      : await fetch(`${BASE}${path}`, { headers: { Origin: BASE } });
    check(
      `anonymous request to ${label} is refused`,
      response.status === 401,
      `got ${response.status}`,
    );
  }

  for (const [label, path] of [
    ["chat UI", "/chat"],
    ["account page", "/account"],
  ]) {
    const response = await fetch(`${BASE}${path}`, { redirect: "manual" });
    check(
      `anonymous visit to the ${label} redirects to sign-in`,
      response.status >= 300 &&
        response.status < 400 &&
        (response.headers.get("location") ?? "").includes("/login"),
      `got ${response.status}`,
    );
  }

  for (const path of ["/", "/pricing", "/login", "/register"]) {
    const response = await fetch(`${BASE}${path}`);
    check(`${path} is publicly reachable`, response.ok, `got ${response.status}`);
  }

  // A forged session cookie must not be accepted: middleware only checks that
  // a cookie exists, so the route handlers have to do the real validation.
  const forgedSession = await post("/api/chat", {
    body: chatBody,
    headers: { Origin: BASE, Cookie: `router_session=${"a".repeat(43)}` },
  });
  check(
    "forged session cookie is rejected by the route handler",
    forgedSession.status === 401,
    `got ${forgedSession.status}`,
  );

  // --- Credentials ----------------------------------------------------------
  console.log("\nCredentials");
  const weak = await post("/api/auth/register", {
    body: { email: `probe-${Date.now()}@example.com`, password: "password123" },
    headers: { Origin: BASE },
  });
  check("weak passwords are refused at registration", weak.status === 400, `got ${weak.status}`);

  const wrongPassword = await post("/api/auth/login", {
    body: { email: `absent-${Date.now()}@example.com`, password: "does not matter here" },
    headers: { Origin: BASE },
  });
  const unknownEmail = await post("/api/auth/login", {
    body: { email: `absent-${Date.now()}-b@example.com`, password: "different password" },
    headers: { Origin: BASE },
  });
  const [a, b] = await Promise.all([wrongPassword.json(), unknownEmail.json()]);
  check(
    "sign-in failures do not reveal whether an email is registered",
    a?.error?.message === b?.error?.message,
  );

  // Brute force is the one attack a password endpoint always faces.
  let loginLimited = false;
  for (let i = 0; i < 14; i += 1) {
    const response = await post("/api/auth/login", {
      body: { email: "founder@example.com", password: `guess-${i}` },
      headers: { Origin: BASE },
    });
    if (response.status === 429) {
      loginLimited = true;
      break;
    }
  }
  check("sign-in is rate limited", loginLimited);

  // --- Billing webhook ------------------------------------------------------
  console.log("\nBilling webhook");
  const unsigned = await fetch(`${BASE}/api/billing/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "evt_probe", type: "customer.subscription.updated" }),
  });
  check("unsigned webhook is refused", unsigned.status === 400, `got ${unsigned.status}`);

  const badSignature = await fetch(`${BASE}/api/billing/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
    body: JSON.stringify({ id: "evt_probe2", type: "customer.subscription.updated" }),
  });
  check(
    "webhook with a forged signature is refused",
    badSignature.status === 400,
    `got ${badSignature.status}`,
  );

  // --- Cross-site request forgery -----------------------------------------
  // Run as a signed-in user: a cross-site request only has value to an
  // attacker if it rides a real session.
  console.log("\nCSRF (as a signed-in user)");
  const signedIn = await signIn();
  check("probe account could be created for the CSRF checks", signedIn);
  const textPlain = await post("/api/chat", {
    authed: true,
    body: chatBody,
    headers: { "Content-Type": "text/plain", Origin: "https://evil.example" },
  });
  check(
    "cross-origin text/plain POST is rejected (no-preflight bypass)",
    textPlain.status === 403 || textPlain.status === 415,
    `got ${textPlain.status}`,
  );

  const crossOrigin = await post("/api/chat", {
    authed: true,
    body: chatBody,
    headers: { Origin: "https://evil.example" },
  });
  check("cross-origin JSON POST is rejected", crossOrigin.status === 403, `got ${crossOrigin.status}`);

  const fetchSite = await post("/api/chat", {
    authed: true,
    body: chatBody,
    headers: { "Sec-Fetch-Site": "cross-site" },
  });
  check("Sec-Fetch-Site: cross-site is rejected", fetchSite.status === 403, `got ${fetchSite.status}`);

  const forgedHost = await post("/api/chat", {
    authed: true,
    body: chatBody,
    headers: { Origin: "https://evil.example", "X-Forwarded-Host": "evil.example" },
  });
  check(
    "forged X-Forwarded-Host cannot fake a same-origin request",
    forgedHost.status === 403,
    `got ${forgedHost.status}`,
  );

  // Origins and content types that have historically slipped past this kind of
  // check: a sandboxed frame sends `null`, a sibling subdomain reports
  // `same-site`, and form-encoded posts never need a preflight.
  for (const [label, headers] of [
    ["Origin: null (sandboxed frame)", { Origin: "null" }],
    ["Sec-Fetch-Site: same-site (sibling subdomain)", { "Sec-Fetch-Site": "same-site" }],
    ["charset parameter on the content type", {
      "Content-Type": "application/json; charset=utf-8",
      Origin: "https://evil.example",
    }],
    ["multipart/form-data form post", {
      "Content-Type": "multipart/form-data",
      Origin: "https://evil.example",
    }],
    ["urlencoded form post", {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: "https://evil.example",
    }],
    ["origin that merely prefixes the real host", { Origin: "http://127.0.0.1" }],
    ["origin that suffixes the real host", {
      Origin: `${BASE}.evil.example`,
    }],
  ]) {
    const response = await post("/api/chat", { authed: true, body: chatBody, headers });
    check(
      `cross-origin rejected: ${label}`,
      response.status === 403 || response.status === 415,
      `got ${response.status}`,
    );
  }

  // A rebound hostname is the one way a browser can make a cross-site request
  // that it genuinely believes is same-origin, so the Host header is checked
  // before it is used to decide what "same origin" means.
  const rebound = await rawPost("/api/chat", {
    host: "rebound.evil.example",
    headers: {
      Origin: "http://rebound.evil.example",
      "Sec-Fetch-Site": "same-origin",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(chatBody),
  });
  check(
    "forged Host is rejected by the host check (DNS rebinding)",
    rebound.status === 403 && rebound.body?.error?.code === "unexpected_host",
    `got ${rebound.status} ${rebound.body?.error?.code ?? ""}`,
  );

  const loopbackHost = await rawPost("/api/chat", {
    host: new URL(BASE).host,
    headers: { Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(chatBody),
  });
  check(
    "loopback and IP-literal hosts work without configuration",
    loopbackHost.body?.error?.code !== "unexpected_host",
    loopbackHost.body?.error?.code ?? "streamed",
  );

  // --- Account recovery ---------------------------------------------------
  console.log("\nAccount recovery");
  const forgotKnown = await post("/api/auth/password/forgot", {
    body: { email: probeEmail },
    headers: { Origin: BASE },
  });
  const forgotUnknown = await post("/api/auth/password/forgot", {
    body: { email: `nobody-${Date.now()}@example.invalid` },
    headers: { Origin: BASE },
  });
  const [knownBody, unknownBody] = await Promise.all([
    forgotKnown.text(),
    forgotUnknown.text(),
  ]);
  check(
    "password reset does not reveal whether an email is registered",
    forgotKnown.status === forgotUnknown.status && knownBody === unknownBody,
    `${forgotKnown.status} vs ${forgotUnknown.status}`,
  );

  for (const [label, path, body] of [
    ["reset with a made-up token", "/api/auth/password/reset", { token: "A".repeat(43), password: "a long new passphrase" }],
    ["reset with a malformed token", "/api/auth/password/reset", { token: "../../etc", password: "a long new passphrase" }],
    ["email confirmation with a made-up token", "/api/auth/email/verify", { token: "B".repeat(43) }],
  ]) {
    const response = await post(path, { body, headers: { Origin: BASE } });
    check(`${label} is refused`, response.status === 400, `got ${response.status}`);
  }

  const crossSiteReset = await post("/api/auth/password/reset", {
    body: { token: "A".repeat(43), password: "a long new passphrase" },
    headers: { Origin: "https://evil.example" },
  });
  check("cross-origin password reset is refused", crossSiteReset.status === 403, `got ${crossSiteReset.status}`);

  // --- Saved chats ---------------------------------------------------------
  console.log("\nSaved chats");
  const anonymousChats = await fetch(`${BASE}/api/chats`);
  check("anonymous request for chat history is refused", anonymousChats.status === 401, `got ${anonymousChats.status}`);

  const listing = await fetch(`${BASE}/api/chats`, { headers: { Cookie: cookie } });
  const listingBody = await listing.json().catch(() => ({}));
  const syncOn = listing.ok && listingBody.enabled === true;
  check("signed-in user can list their chats", listing.ok, `got ${listing.status}`);

  const canary = `canary-${Math.random().toString(36).slice(2)}-secret`;
  const chatId = `probe${Date.now()}`;
  const now = Date.now();
  const probeChat = {
    id: chatId,
    title: canary,
    modelId: "gpt-5-mini",
    createdAt: now,
    updatedAt: now,
    messages: [{ id: "m1", role: "user", content: canary, createdAt: now }],
  };
  const put = (headers = {}, chat = probeChat, id = chatId, who = cookie) =>
    fetch(`${BASE}/api/chats/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: BASE, Cookie: who, ...headers },
      body: JSON.stringify({ chat }),
    });

  const crossSiteSave = await put({ Origin: "https://evil.example" });
  check("cross-origin chat save is refused", crossSiteSave.status === 403, `got ${crossSiteSave.status}`);

  const reboundRead = await rawPost("/api/chats", {
    method: "GET",
    host: "rebound.evil.example",
    headers: { Cookie: cookie },
  });
  check(
    "chat history cannot be read through a rebound hostname",
    reboundRead.status === 403,
    `got ${reboundRead.status}`,
  );

  // A second, separate account for the isolation checks below.
  const other = await registerAccount();

  if (!syncOn) {
    console.log("  (chat sync is off on this server — set APP_ENCRYPTION_KEY to run the sync checks)");
  } else {
    const saved = await put();
    check("chat can be saved", saved.ok, `got ${saved.status}`);

    const mismatched = await put({}, { ...probeChat, id: "different" });
    check("chat id in the body must match the URL", mismatched.status === 400, `got ${mismatched.status}`);

    const future = await put({}, { ...probeChat, updatedAt: Date.now() + 365 * 86_400_000 });
    check("far-future timestamps are refused", future.status === 400, `got ${future.status}`);

    const mine = await (await fetch(`${BASE}/api/chats`, { headers: { Cookie: cookie } })).json();
    check(
      "saved chat comes back to its owner",
      mine.chats?.some((c) => c.id === chatId && c.title === canary),
    );

    const theirs = await (await fetch(`${BASE}/api/chats`, { headers: { Cookie: other.cookie } })).json();
    check(
      "another account cannot see it",
      !JSON.stringify(theirs).includes(canary),
    );

    // Same id from another account writes that account's own row, never ours.
    await put({}, { ...probeChat, title: "overwritten", messages: [], updatedAt: now + 1 }, chatId, other.cookie);
    const stillMine = await (await fetch(`${BASE}/api/chats`, { headers: { Cookie: cookie } })).json();
    check(
      "another account cannot overwrite it by reusing the id",
      stillMine.chats?.some((c) => c.id === chatId && c.title === canary),
    );

    const otherDelete = await fetch(`${BASE}/api/chats/${chatId}`, {
      method: "DELETE",
      headers: { Origin: BASE, Cookie: other.cookie },
    });
    const afterOtherDelete = await (await fetch(`${BASE}/api/chats`, { headers: { Cookie: cookie } })).json();
    check(
      "another account cannot delete it",
      otherDelete.ok && afterOtherDelete.chats?.some((c) => c.id === chatId),
    );
  }

  // --- Admin console -------------------------------------------------------
  console.log("\nAdmin console");
  const adminPage = await fetch(`${BASE}/admin`, { headers: { Cookie: cookie }, redirect: "manual" });
  check("a regular user gets 404 from /admin", adminPage.status === 404, `got ${adminPage.status}`);

  const adminApi = await post(`/api/admin/users/${other.id}`, {
    authed: true,
    body: { action: "disable", note: "probe" },
    headers: { Origin: BASE },
  });
  check("a regular user gets 404 from the admin API", adminApi.status === 404, `got ${adminApi.status}`);

  const anonymousAdmin = await post(`/api/admin/users/${other.id}`, {
    body: { action: "disable", note: "probe" },
    headers: { Origin: BASE },
  });
  check("anonymous admin API call is refused", anonymousAdmin.status === 401, `got ${anonymousAdmin.status}`);

  // --- Operations ----------------------------------------------------------
  console.log("\nOperations");
  const health = await fetch(`${BASE}/api/health`);
  const healthBody = await health.json().catch(() => ({}));
  check("health check answers without detail", health.ok && Object.keys(healthBody).join() === "ok");

  const cronAnon = await fetch(`${BASE}/api/cron/cleanup`);
  check("cleanup job refuses anonymous callers", cronAnon.status === 401 || cronAnon.status === 404, `got ${cronAnon.status}`);
  const cronWrong = await fetch(`${BASE}/api/cron/cleanup`, {
    headers: { Authorization: `Bearer ${"x".repeat(48)}` },
  });
  check("cleanup job refuses a wrong secret", cronWrong.status === 401 || cronWrong.status === 404, `got ${cronWrong.status}`);
  if (process.env.CRON_SECRET) {
    const cronRight = await fetch(`${BASE}/api/cron/cleanup`, {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    check("cleanup job runs with the right secret", cronRight.ok, `got ${cronRight.status}`);
  }

  // --- Database-level protections -------------------------------------------
  if (process.env.DATABASE_URL) {
    await databaseChecks({ canary, chatId, syncOn, other });
  } else {
    console.log("\n(Set DATABASE_URL to also check encryption at rest and the admin flow.)");
  }

  // --- Request limits ------------------------------------------------------
  console.log("\nRequest limits");
  // Signed out, these are refused by authentication before their own checks
  // run; either way nothing reaches a provider.
  const huge = await post("/api/chat", {
    body: { ...chatBody, messages: [{ role: "user", content: "A".repeat(3_000_000) }] },
    headers: { Origin: BASE },
  });
  check(
    "oversized body never reaches a provider",
    huge.status === 413 || huge.status === 401,
    `got ${huge.status}`,
  );

  for (const [label, body] of [
    ["null message entry", { modelId: "gpt-4o", messages: [null] }],
    ["unknown role", { modelId: "gpt-4o", messages: [{ role: "root", content: "x" }] }],
    ["non-string content", { modelId: "gpt-4o", messages: [{ role: "user", content: { a: 1 } }] }],
  ]) {
    const response = await post("/api/chat", { body, headers: { Origin: BASE } });
    check(
      `malformed body refused (${label})`,
      response.status === 400 || response.status === 401,
      `got ${response.status}`,
    );
  }

  // --- Response headers ----------------------------------------------------
  console.log("\nSecurity headers");
  const page = await fetch(BASE);
  const csp = page.headers.get("content-security-policy") ?? "";
  check("Content-Security-Policy is set", csp.length > 0);
  check("script-src uses a per-request nonce", /script-src[^;]*'nonce-/.test(csp), csp.slice(0, 80));
  check("script-src has no 'unsafe-inline'", !/script-src[^;]*'unsafe-inline'/.test(csp));
  check("framing is denied", /frame-ancestors 'none'/.test(csp));
  check("remote images are not allowed (beacon channel)", !/img-src[^;]*https?:/.test(csp));
  check("connect-src is limited to same origin", /connect-src 'self'/.test(csp));
  check("X-Frame-Options: DENY", page.headers.get("x-frame-options") === "DENY");
  check("X-Content-Type-Options: nosniff", page.headers.get("x-content-type-options") === "nosniff");
  check("Referrer-Policy: no-referrer", page.headers.get("referrer-policy") === "no-referrer");
  check("Permissions-Policy is set", Boolean(page.headers.get("permissions-policy")));
  check("framework version is not advertised", !page.headers.get("x-powered-by"));

  const me = await fetch(`${BASE}/api/me`);
  check(
    "account responses are not cacheable",
    (me.headers.get("cache-control") ?? "").includes("no-store"),
  );

  // --- Rate limiting -------------------------------------------------------
  console.log("\nRate limiting");
  let limited = false;
  for (let i = 0; i < 45; i += 1) {
    const response = await post("/api/chat", {
      authed: true,
      body: chatBody,
      headers: { Origin: BASE },
    });
    if (response.status === 429) {
      limited = true;
      check("429 carries Retry-After", Boolean(response.headers.get("retry-after")));
      break;
    }
  }
  check("a signed-in caller is rate limited on chat", limited);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) {
    console.log(`Failed: ${failures.join(", ")}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("security-check could not run:", error.message);
  process.exit(2);
});
