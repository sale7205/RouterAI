import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// The app reads .env.local (Next's convention); the Prisma CLI does not, so it
// is loaded here first, with .env as the fallback. Neither overrides a value
// already set in the real environment, which is what production uses.
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

/**
 * Prisma 7 takes the connection here rather than in the schema. The runtime
 * client is built with the pg driver adapter in src/lib/db.ts.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
