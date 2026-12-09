import type { Prisma, PrismaClient } from "@marketingpulse/database";

export type AuditLogInput = {
  organizationId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

export async function recordAuditLog(
  db: Pick<PrismaClient, "auditLog">,
  input: AuditLogInput,
): Promise<void> {
  await db.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata,
    },
  });
}
