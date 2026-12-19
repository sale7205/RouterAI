import { prisma } from "@/lib/db";
import { tokensMatch } from "@/lib/server/account/session";
import { reportError } from "@/lib/server/monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Housekeeping: drops rows that have stopped meaning anything. Safe to run as
 * often as you like; schedule it daily (vercel.json does on Vercel, or call it
 * from any cron with `Authorization: Bearer $CRON_SECRET`).
 *
 * Without CRON_SECRET the route does not exist, so it cannot be poked
 * anonymously.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return new Response("Not found", { status: 404 });
  }

  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!presented || !tokensMatch(presented, secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const now = new Date();
    const [sessions, tokens, counters, tombstones] = await prisma.$transaction([
      prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
      prisma.verificationToken.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: new Date(now.getTime() - 7 * DAY) } },
            { consumedAt: { lt: new Date(now.getTime() - 7 * DAY) } },
          ],
        },
      }),
      prisma.rateLimitCounter.deleteMany({ where: { expiresAt: { lt: now } } }),
      // Long enough for every device to have synced the deletion.
      prisma.conversation.deleteMany({
        where: { deletedAt: { lt: new Date(now.getTime() - 90 * DAY) } },
      }),
    ]);

    return Response.json(
      {
        ok: true,
        removed: {
          sessions: sessions.count,
          tokens: tokens.count,
          rateLimitCounters: counters.count,
          chatTombstones: tombstones.count,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    reportError(error, { where: "api/cron/cleanup" });
    return Response.json({ ok: false }, { status: 500 });
  }
}
