// Loaded before every test file (see the "test" script in package.json).
// Unit tests never touch a database: the rate limiter uses its memory store,
// and the Prisma client is created against an address nothing listens on.
process.env.RATE_LIMIT_STORE = "memory";
process.env.DATABASE_URL ??= "postgresql://unused:unused@127.0.0.1:1/unused";
