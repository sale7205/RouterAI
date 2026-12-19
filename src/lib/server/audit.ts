import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";

/**
 * Appends to the audit trail. Pass the transaction client when the action is
 * itself transactional, so the record and the change commit or fail together.
 * The table is append-only at the database level (see the migration).
 */
export async function audit(
  entry: {
    actorId?: string | null;
    action: string;
    targetUserId?: string | null;
    details?: Prisma.InputJsonValue;
    ip?: string | null;
  },
  client: Pick<typeof prisma, "auditLog"> | Prisma.TransactionClient = prisma,
) {
  return client.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action.slice(0, 64),
      targetUserId: entry.targetUserId ?? null,
      details: entry.details,
      ip: entry.ip?.slice(0, 64) ?? null,
    },
  });
}
