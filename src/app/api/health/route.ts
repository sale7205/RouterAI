import { prisma } from "@/lib/db";
import { isSelfHosted } from "@/lib/server/mode";
import { reportError } from "@/lib/server/monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liveness and (in SaaS mode) database reachability, for an uptime monitor or
 * load balancer. Never returns secrets or internal error details.
 */
export async function GET() {
  if (isSelfHosted()) {
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("database ping timed out")), 3_000),
      ),
    ]);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportError(error, { where: "api/health" });
    return Response.json(
      { ok: false },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
