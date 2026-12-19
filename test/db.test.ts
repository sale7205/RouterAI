import assert from "node:assert/strict";
import { rootCertificates } from "node:tls";
import { describe, it } from "node:test";
import { connectionSettings } from "@/lib/db";
import { SUPABASE_ROOT_CA_2021 } from "@/lib/server/certs/supabase";

const SUPABASE =
  "postgresql://router_app.ref:pw@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require&schema=router";

describe("database connection settings", () => {
  it("reads the schema from the URL", () => {
    assert.equal(connectionSettings(SUPABASE).schema, "router");
    assert.equal(connectionSettings("postgresql://u:p@localhost/db").schema, undefined);
    // Anything that is not a plain identifier is ignored rather than injected.
    assert.equal(connectionSettings("postgresql://u:p@localhost/db?schema=a;drop").schema, undefined);
  });

  it("verifies Supabase certificates against the bundled CA plus public roots", () => {
    const settings = connectionSettings(SUPABASE, {} as NodeJS.ProcessEnv);
    assert.equal(settings.ssl?.rejectUnauthorized, true);
    const ca = settings.ssl?.ca as string[];
    assert.ok(ca.includes(SUPABASE_ROOT_CA_2021));
    assert.equal(ca.length, rootCertificates.length + 1);
    // The URL's sslmode would override the explicit settings, so it is removed.
    assert.equal(new URL(settings.connectionString).searchParams.get("sslmode"), null);
    assert.equal(new URL(settings.connectionString).searchParams.get("schema"), "router");
  });

  it("verifies other remote hosts with the public roots, even without sslmode", () => {
    const settings = connectionSettings("postgresql://u:p@db.example.com/router", {} as NodeJS.ProcessEnv);
    assert.deepEqual(settings.ssl, { rejectUnauthorized: true });
  });

  it("accepts an extra private CA from the environment", () => {
    const pem = "-----BEGIN CERTIFICATE-----\\nAAAA\\n-----END CERTIFICATE-----";
    const settings = connectionSettings("postgresql://u:p@db.example.com/router", {
      DATABASE_CA_CERT: pem,
    } as unknown as NodeJS.ProcessEnv);
    assert.ok((settings.ssl?.ca as string[]).some((c) => c.includes("AAAA\n")));
  });

  it("leaves local and explicitly unencrypted connections alone", () => {
    assert.equal(connectionSettings("postgresql://u:p@127.0.0.1:5432/router").ssl, undefined);
    assert.equal(connectionSettings("postgresql://u:p@db.example.com/r?sslmode=disable").ssl, undefined);
  });
});
