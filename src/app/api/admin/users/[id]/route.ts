import { z } from "zod";
import { prisma } from "@/lib/db";
import { formatUsd, usdToMicros } from "@/lib/billing/money";
import { accountJson, requestContext } from "@/lib/server/account/responses";
import { requireAdmin } from "@/lib/server/admin";
import { audit } from "@/lib/server/audit";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { enforceSubjectLimit, RULES } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Largest single credit adjustment, so a typo cannot hand out thousands. */
const MAX_ADJUSTMENT_USD = Number(process.env.ADMIN_MAX_CREDIT_USD ?? 500);

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("adjust_credit"),
    amountUsd: z.number().finite(),
    note: z.string().trim().min(3).max(300),
  }),
  z.object({ action: z.literal("revoke_sessions"), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("disable"), note: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal("enable"), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("verify_email"), note: z.string().trim().max(300).optional() }),
]);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertBrowserSafeRequest(request);
    const admin = await requireAdmin();
    await enforceSubjectLimit(admin.id, RULES.admin);

    const { id } = await context.params;
    if (!/^[a-z0-9]{10,40}$/i.test(id)) throw new HttpError("Not found.", 404, "not_found");

    const parsed = schema.safeParse(await readJsonBody<unknown>(request, 4_096));
    if (!parsed.success) {
      throw new HttpError("That action is not valid. Check the amount and note.", 400, "invalid_input");
    }
    const input = parsed.data;
    const ip = requestContext(request).ip;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw new HttpError("Not found.", 404, "not_found");

    if (target.id === admin.id && (input.action === "disable" || input.action === "revoke_sessions")) {
      throw new HttpError("Use another admin account to do that to yourself.", 400, "self_action");
    }

    switch (input.action) {
      case "adjust_credit": {
        if (input.amountUsd === 0 || Math.abs(input.amountUsd) > MAX_ADJUSTMENT_USD) {
          throw new HttpError(
            `Enter a non-zero amount of at most ${MAX_ADJUSTMENT_USD} USD either way.`,
            400,
            "invalid_amount",
          );
        }
        const amountMicroUsd = usdToMicros(input.amountUsd);
        if (amountMicroUsd < 0 && target.balanceMicroUsd + amountMicroUsd < 0) {
          throw new HttpError(
            `The balance is only ${formatUsd(target.balanceMicroUsd)}; it cannot go below zero.`,
            400,
            "insufficient_balance",
          );
        }
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id },
            data: { balanceMicroUsd: { increment: amountMicroUsd } },
          });
          await tx.ledgerEntry.create({
            data: {
              userId: id,
              amountMicroUsd,
              reason: "MANUAL_GRANT",
              note: `${input.note} (by ${admin.email})`.slice(0, 400),
            },
          });
          await audit(
            {
              actorId: admin.id,
              action: "user.credit_adjusted",
              targetUserId: id,
              details: { amountMicroUsd, note: input.note },
              ip,
            },
            tx,
          );
        });
        break;
      }

      case "revoke_sessions": {
        await prisma.$transaction(async (tx) => {
          const { count } = await tx.session.deleteMany({ where: { userId: id } });
          await audit(
            { actorId: admin.id, action: "user.sessions_revoked", targetUserId: id, details: { count, note: input.note ?? null }, ip },
            tx,
          );
        });
        break;
      }

      case "disable": {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({ where: { id }, data: { disabledAt: new Date() } });
          await tx.session.deleteMany({ where: { userId: id } });
          await audit(
            { actorId: admin.id, action: "user.disabled", targetUserId: id, details: { note: input.note }, ip },
            tx,
          );
        });
        break;
      }

      case "enable": {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({ where: { id }, data: { disabledAt: null } });
          await audit(
            { actorId: admin.id, action: "user.enabled", targetUserId: id, details: { note: input.note ?? null }, ip },
            tx,
          );
        });
        break;
      }

      case "verify_email": {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({ where: { id }, data: { emailVerifiedAt: target.emailVerifiedAt ?? new Date() } });
          await audit(
            { actorId: admin.id, action: "user.email_marked_verified", targetUserId: id, details: { note: input.note ?? null }, ip },
            tx,
          );
        });
        break;
      }
    }

    return accountJson({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/admin/users/[id]" });
    return accountJson({ error: { message: "The action failed.", code: "server_error" } }, 500);
  }
}
