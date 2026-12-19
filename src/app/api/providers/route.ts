import { assertKnownHost } from "@/lib/server/guard";
import { fromHttpError, HttpError } from "@/lib/server/http";
import { providerAccessSummary } from "@/lib/server/keys";
import { enforceRateLimit, RULES } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reports which AI providers have credentials configured in the server `.env`
 * (or via Vercel AI Gateway). Returns booleans only — never exposes secret values.
 */
export async function GET(request: Request) {
  try {
    assertKnownHost(request);
    await enforceRateLimit(request, RULES.status);
    return Response.json(providerAccessSummary(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    return Response.json(
      { error: { message: "Could not read provider status.", code: "server_error" } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
