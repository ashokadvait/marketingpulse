import { createHash, randomBytes } from "node:crypto";
import type { OrganizationRole, Prisma, PrismaClient } from "@marketingpulse/database";
import { z } from "zod";
import { recordAuditLog } from "../audit/service";
import { canAssignRole, requireOrganizationMember } from "../auth/rbac";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens")
    .min(2)
    .max(60)
    .optional(),
  logoUrl: z.string().url().optional().nullable(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  logoUrl: z.string().url().optional().nullable(),
  brandConfig: z.record(z.unknown()).optional(),
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["OWNER", "ADMIN", "MARKETING_MANAGER", "ANALYST", "CLIENT_VIEWER"]),
});

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "org"}-${suffix}`;
}

export class OrganizationService {
  constructor(private readonly db: PrismaClient) {}

  async listForUser(userId: string) {
    const memberships = await this.db.organizationMember.findMany({
      where: { userId },
      include: {
        organization: {
          include: {
            _count: {
              select: { websites: true, members: true },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return memberships.map((m) => ({
      ...m.organization,
      role: m.role,
    }));
  }

  async create(userId: string, rawInput: z.infer<typeof createOrganizationSchema>) {
    const input = createOrganizationSchema.parse(rawInput);
    const slug = input.slug ?? slugify(input.name);

    const existing = await this.db.organization.findUnique({ where: { slug } });
    if (existing) {
      throw new ConflictError(`Organization slug "${slug}" is already taken`);
    }

    const organization = await this.db.organization.create({
      data: {
        name: input.name,
        slug,
        logoUrl: input.logoUrl ?? null,
        members: {
          create: {
            userId,
            role: "OWNER",
          },
        },
      },
    });

    await recordAuditLog(this.db, {
      organizationId: organization.id,
      actorUserId: userId,
      action: "organization.created",
      entityType: "Organization",
      entityId: organization.id,
      metadata: { name: organization.name, slug: organization.slug },
    });

    return { ...organization, role: "OWNER" as OrganizationRole };
  }

  async getById(userId: string, organizationId: string) {
    const membership = await requireOrganizationMember(
      this.db,
      userId,
      organizationId,
      "organization:read",
    );

    const organization = await this.db.organization.findUnique({
      where: { id: organizationId },
      include: {
        _count: {
          select: { websites: true, members: true },
        },
      },
    });

    if (!organization) {
      throw new NotFoundError("Organization not found");
    }

    return { ...organization, role: membership.role };
  }

  async update(
    userId: string,
    organizationId: string,
    rawInput: z.infer<typeof updateOrganizationSchema>,
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "organization:update");
    const input = updateOrganizationSchema.parse(rawInput);

    const updated = await this.db.organization.update({
      where: { id: organizationId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        ...(input.brandConfig !== undefined
          ? { brandConfig: input.brandConfig as Prisma.InputJsonValue }
          : {}),
      },
    });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "organization.updated",
      entityType: "Organization",
      entityId: organizationId,
      metadata: { fields: Object.keys(input) },
    });

    return updated;
  }

  async listMembers(userId: string, organizationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "members:read");

    const [members, pendingInvites] = await Promise.all([
      this.db.organizationMember.findMany({
        where: { organizationId },
        include: {
          user: {
            select: { id: true, name: true, email: true, image: true },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.db.organizationInvite.findMany({
        where: {
          organizationId,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return { members, pendingInvites };
  }

  async inviteMember(
    userId: string,
    organizationId: string,
    rawInput: z.infer<typeof inviteMemberSchema>,
  ) {
    const actor = await requireOrganizationMember(
      this.db,
      userId,
      organizationId,
      "members:invite",
    );
    const input = inviteMemberSchema.parse(rawInput);

    if (!canAssignRole(actor.role, input.role)) {
      throw new ForbiddenError(`Role ${actor.role} cannot invite role ${input.role}`);
    }

    // If user already exists and is already a member, reject with 409
    const existingUser = await this.db.user.findUnique({ where: { email: input.email } });
    if (existingUser) {
      const existingMember = await this.db.organizationMember.findUnique({
        where: {
          organizationId_userId: { organizationId, userId: existingUser.id },
        },
      });
      if (existingMember) {
        throw new ConflictError("User is already a member of this organization");
      }
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invite = await this.db.organizationInvite.create({
      data: {
        organizationId,
        email: input.email,
        role: input.role,
        tokenHash,
        invitedByUserId: userId,
        expiresAt,
      },
      select: {
        id: true,
        organizationId: true,
        email: true,
        role: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "organization.member_invited",
      entityType: "OrganizationInvite",
      entityId: invite.id,
      metadata: { email: invite.email, role: invite.role },
    });

    return { invite, inviteToken: rawToken };
  }
}
