/**
 * Grants or removes the admin role. Deliberately a command-line tool: anyone
 * who can run it already has the database credentials, so the web app never
 * needs a code path that can make someone an admin.
 *
 *   npm run admin -- grant you@example.com
 *   npm run admin -- revoke you@example.com
 *   npm run admin -- list
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

async function main() {
  const [command, rawEmail] = process.argv.slice(2);
  const { prisma } = await import("@/lib/db");

  try {
    if (command === "list") {
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN" },
        select: { email: true, createdAt: true, lastLoginAt: true },
        orderBy: { createdAt: "asc" },
      });
      if (admins.length === 0) console.log("No admins.");
      for (const admin of admins) {
        console.log(`${admin.email}  (last sign-in ${admin.lastLoginAt?.toISOString() ?? "never"})`);
      }
      return;
    }

    if ((command !== "grant" && command !== "revoke") || !rawEmail) {
      console.error("Usage: npm run admin -- <grant|revoke> <email> | list");
      process.exitCode = 1;
      return;
    }

    const email = rawEmail.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      console.error(`No account for ${email}. Sign up first, then run this again.`);
      process.exitCode = 1;
      return;
    }

    const role = command === "grant" ? "ADMIN" : "USER";
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { role } }),
      // Existing sessions predate the change; a fresh sign-in is required.
      prisma.session.deleteMany({ where: { userId: user.id } }),
      prisma.auditLog.create({
        data: {
          actorId: null,
          action: command === "grant" ? "admin.granted" : "admin.revoked",
          targetUserId: user.id,
          details: { via: "cli", host: process.env.HOSTNAME ?? null },
        },
      }),
    ]);

    console.log(
      command === "grant"
        ? `${email} is now an admin. They have been signed out; sign in again to open /admin.`
        : `${email} is no longer an admin.`,
    );
    if (command === "grant" && !user.emailVerifiedAt) {
      console.warn("Warning: this account has not verified its email address.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
