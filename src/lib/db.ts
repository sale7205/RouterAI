import { rootCertificates, type ConnectionOptions } from "node:tls";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma";
import { SUPABASE_ROOT_CA_2021 } from "@/lib/server/certs/supabase";

/**
 * Prisma 7 talks to Postgres through a driver adapter. In development Next
 * reloads modules on every edit, so the client is cached on globalThis to stop
 * each reload opening another connection pool.
 *
 * The only thing a deployment has to provide is DATABASE_URL. Any managed
 * Postgres works (Supabase, Neon, RDS, Cloud SQL, Railway). On serverless
 * hosts, point DATABASE_URL at the provider's pooled endpoint and keep
 * DATABASE_POOL_MAX small.
 *
 * TLS: connections to anything but localhost are encrypted *and* the server's
 * certificate is verified. Supabase signs its database certificates with its
 * own root CA, which is bundled (src/lib/server/certs) and trusted alongside
 * the public roots; any other private CA can be supplied as DATABASE_CA_CERT.
 */
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
/** URL parameters that would override an explicit `ssl` object in node-postgres. */
const SSL_PARAMS = ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"];

export interface ConnectionSettings {
  connectionString: string;
  ssl?: ConnectionOptions;
  schema?: string;
}

/**
 * Turns DATABASE_URL into what the driver needs. Exported for tests.
 *
 * - `?schema=router` keeps the app's tables in their own schema (on Supabase,
 *   outside the schemas its public Data API serves). Prisma's CLI reads the
 *   same parameter.
 * - For remote hosts, TLS with certificate verification is always on unless
 *   the URL says `sslmode=disable` explicitly.
 */
export function connectionSettings(
  databaseUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): ConnectionSettings {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return { connectionString: databaseUrl };
  }

  const schemaParam = url.searchParams.get("schema");
  const schema =
    schemaParam && /^[a-z_][a-z0-9_]{0,62}$/i.test(schemaParam) ? schemaParam : undefined;

  const host = url.hostname.toLowerCase();
  const sslmode = url.searchParams.get("sslmode");
  if (LOCAL_HOSTS.has(host) || sslmode === "disable") {
    return { connectionString: databaseUrl, schema };
  }

  const extraCa = env.DATABASE_CA_CERT?.trim().replace(/\\n/g, "\n");
  const isSupabase = host.endsWith(".supabase.com") || host.endsWith(".supabase.co");
  const privateCas = [extraCa, isSupabase ? SUPABASE_ROOT_CA_2021 : undefined].filter(
    (ca): ca is string => Boolean(ca),
  );

  for (const param of SSL_PARAMS) url.searchParams.delete(param);

  return {
    connectionString: url.toString(),
    schema,
    ssl: {
      rejectUnauthorized: true,
      // Adding a CA replaces Node's default trust store, so the public roots
      // are passed back in alongside it.
      ...(privateCas.length > 0 ? { ca: [...rootCertificates, ...privateCas] } : {}),
    },
  };
}

function createPrismaClient(): PrismaClient {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.local.example and point it at your Postgres database.",
    );
  }

  const { connectionString, ssl, schema } = connectionSettings(databaseUrl);

  return new PrismaClient({
    adapter: new PrismaPg(
      {
        connectionString,
        ssl,
        max: positiveInt(process.env.DATABASE_POOL_MAX, 10),
        // Fail fast rather than queueing requests behind a dead database.
        connectionTimeoutMillis: positiveInt(process.env.DATABASE_CONNECT_TIMEOUT_MS, 10_000),
        idleTimeoutMillis: 30_000,
      },
      { schema },
    ),
    log:
      process.env.NODE_ENV === "development"
        ? ["warn", "error"]
        : ["error"],
  });
}

function client(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createPrismaClient();
  return globalForPrisma.prisma;
}

/**
 * Created on first use rather than at import, so `next build` (which loads
 * route modules to collect page data) needs no DATABASE_URL and no secrets.
 * One client per process; in development it survives hot reloads too.
 */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const instance = client();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}
