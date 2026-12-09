import type { OrganizationRole, PrismaClient } from "@marketingpulse/database";
import { ForbiddenError } from "../errors";

export type Permission =
  | "organization:read"
  | "organization:update"
  | "organization:delete"
  | "members:read"
  | "members:invite"
  | "members:manage"
  | "websites:read"
  | "websites:manage"
  | "integrations:read"
  | "integrations:manage"
  | "reports:read"
  | "reports:preview"
  | "reports:send"
  | "schedules:manage"
  | "audit:read";

const ROLE_PERMISSIONS: Record<OrganizationRole, ReadonlySet<Permission>> = {
  OWNER: new Set<Permission>([
    "organization:read",
    "organization:update",
    "organization:delete",
    "members:read",
    "members:invite",
    "members:manage",
    "websites:read",
    "websites:manage",
    "integrations:read",
    "integrations:manage",
    "reports:read",
    "reports:preview",
    "reports:send",
    "schedules:manage",
    "audit:read",
  ]),
  ADMIN: new Set<Permission>([
    "organization:read",
    "organization:update",
    "members:read",
    "members:invite",
    "members:manage",
    "websites:read",
    "websites:manage",
    "integrations:read",
    "integrations:manage",
    "reports:read",
    "reports:preview",
    "reports:send",
    "schedules:manage",
    "audit:read",
  ]),
  MARKETING_MANAGER: new Set<Permission>([
    "organization:read",
    "members:read",
    "websites:read",
    "integrations:read",
    "integrations:manage",
    "reports:read",
    "reports:preview",
    "reports:send",
    "schedules:manage",
  ]),
  ANALYST: new Set<Permission>([
    "organization:read",
    "websites:read",
    "reports:read",
    "reports:preview",
  ]),
  CLIENT_VIEWER: new Set<Permission>(["reports:read"]),
};

const ROLE_RANK: Record<OrganizationRole, number> = {
  OWNER: 50,
  ADMIN: 40,
  MARKETING_MANAGER: 30,
  ANALYST: 20,
  CLIENT_VIEWER: 10,
};

export function hasPermission(role: OrganizationRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Prevents privilege escalation: non-owners cannot assign OWNER,
 * and an actor can only assign roles strictly below or equal to their allowed ceiling.
 */
export function canAssignRole(actorRole: OrganizationRole, targetRole: OrganizationRole): boolean {
  if (actorRole === "OWNER") return true;
  if (actorRole === "ADMIN") {
    return targetRole !== "OWNER" && ROLE_RANK[targetRole] <= ROLE_RANK.ADMIN;
  }
  return false;
}

export type ActiveMembership = {
  id: string;
  organizationId: string;
  userId: string;
  role: OrganizationRole;
};

/**
 * Resolves and authorizes a user's active membership in an organization.
 * Never trusts an organizationId from request params without validating membership in DB.
 */
export async function requireOrganizationMember(
  db: Pick<PrismaClient, "organizationMember">,
  userId: string,
  organizationId: string,
  requiredPermission?: Permission,
): Promise<ActiveMembership> {
  const membership = await db.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId,
        userId,
      },
    },
    select: {
      id: true,
      organizationId: true,
      userId: true,
      role: true,
    },
  });

  if (!membership) {
    throw new ForbiddenError("You do not have access to this organization");
  }

  if (requiredPermission && !hasPermission(membership.role, requiredPermission)) {
    throw new ForbiddenError(`Missing required permission: ${requiredPermission}`);
  }

  return membership;
}
