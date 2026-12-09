import type { PrismaClient } from "@marketingpulse/database";
import { z } from "zod";
import { recordAuditLog } from "../audit/service";
import { requireOrganizationMember } from "../auth/rbac";
import { ConflictError, NotFoundError } from "../errors";

function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

export const createWebsiteSchema = z.object({
  organizationId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  domain: z
    .string()
    .trim()
    .min(3)
    .max(255)
    .transform(normalizeDomain)
    .refine((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d), "Invalid domain name"),
  timezone: z.string().trim().min(2).max(64).default("Asia/Kolkata"),
  reportingCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .default("INR"),
});

export const updateWebsiteSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  domain: z
    .string()
    .trim()
    .min(3)
    .max(255)
    .transform(normalizeDomain)
    .refine((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d), "Invalid domain name")
    .optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  reportingCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
});

export class WebsiteService {
  constructor(private readonly db: PrismaClient) {}

  async list(userId: string, organizationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "websites:read");

    return this.db.website.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });
  }

  async create(userId: string, rawInput: z.input<typeof createWebsiteSchema>) {
    const input = createWebsiteSchema.parse(rawInput);
    await requireOrganizationMember(this.db, userId, input.organizationId, "websites:manage");

    const existing = await this.db.website.findUnique({
      where: {
        organizationId_domain: {
          organizationId: input.organizationId,
          domain: input.domain,
        },
      },
    });

    if (existing) {
      throw new ConflictError(`Website "${input.domain}" already exists in this organization`);
    }

    const website = await this.db.website.create({
      data: {
        organizationId: input.organizationId,
        name: input.name,
        domain: input.domain,
        timezone: input.timezone,
        reportingCurrency: input.reportingCurrency,
      },
    });

    await recordAuditLog(this.db, {
      organizationId: input.organizationId,
      actorUserId: userId,
      action: "website.created",
      entityType: "Website",
      entityId: website.id,
      metadata: { name: website.name, domain: website.domain },
    });

    return website;
  }

  async getById(userId: string, organizationId: string, websiteId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "websites:read");

    // Always scope query by BOTH id and validated organizationId to prevent IDOR
    const website = await this.db.website.findFirst({
      where: { id: websiteId, organizationId },
    });

    if (!website) {
      throw new NotFoundError("Website not found");
    }

    return website;
  }

  async update(
    userId: string,
    organizationId: string,
    websiteId: string,
    rawInput: z.input<typeof updateWebsiteSchema>,
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "websites:manage");
    const input = updateWebsiteSchema.parse(rawInput);

    const existing = await this.db.website.findFirst({
      where: { id: websiteId, organizationId },
    });
    if (!existing) {
      throw new NotFoundError("Website not found");
    }

    if (input.domain && input.domain !== existing.domain) {
      const conflict = await this.db.website.findUnique({
        where: {
          organizationId_domain: { organizationId, domain: input.domain },
        },
      });
      if (conflict) {
        throw new ConflictError(`Website "${input.domain}" already exists in this organization`);
      }
    }

    const updated = await this.db.website.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.domain !== undefined ? { domain: input.domain } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.reportingCurrency !== undefined
          ? { reportingCurrency: input.reportingCurrency }
          : {}),
      },
    });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "website.updated",
      entityType: "Website",
      entityId: updated.id,
      metadata: { fields: Object.keys(input) },
    });

    return updated;
  }

  async delete(userId: string, organizationId: string, websiteId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "websites:manage");

    const existing = await this.db.website.findFirst({
      where: { id: websiteId, organizationId },
    });
    if (!existing) {
      throw new NotFoundError("Website not found");
    }

    await this.db.website.delete({ where: { id: existing.id } });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "website.deleted",
      entityType: "Website",
      entityId: existing.id,
      metadata: { domain: existing.domain },
    });
  }
}
