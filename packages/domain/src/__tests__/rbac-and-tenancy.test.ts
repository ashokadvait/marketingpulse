import { describe, expect, it } from "vitest";
import { createSecretCipher } from "@marketingpulse/config";
import type { OrganizationRole, PrismaClient } from "@marketingpulse/database";
import { canAssignRole, hasPermission } from "../auth/rbac";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { OrganizationService } from "../organizations/service";
import { PLATFORM_SETTING_KEYS, PlatformSettingService } from "../settings/service";
import { WebsiteService } from "../websites/service";

type MemberRow = { id: string; organizationId: string; userId: string; role: OrganizationRole };
type OrgRow = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  brandConfig: unknown;
};
type WebsiteRow = {
  id: string;
  organizationId: string;
  name: string;
  domain: string;
  timezone: string;
  reportingCurrency: string;
};
type SettingRow = {
  key: string;
  encryptedValue: string;
  description: string | null;
  updatedBy: string | null;
};

/**
 * Lightweight in-memory Prisma double for deterministic tenant-isolation tests.
 */
function createInMemoryDb() {
  const orgs = new Map<string, OrgRow>();
  const members: MemberRow[] = [];
  const websites = new Map<string, WebsiteRow>();
  const settings = new Map<string, SettingRow>();
  const auditLogs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const db = {
    organization: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id) return orgs.get(where.id) ?? null;
        if (where.slug) {
          return [...orgs.values()].find((o) => o.slug === where.slug) ?? null;
        }
        return null;
      },
      create: async ({
        data,
      }: {
        data: {
          name: string;
          slug: string;
          logoUrl?: string | null;
          members?: { create: { userId: string; role: OrganizationRole } };
        };
      }) => {
        const id = `org_${seq++}`;
        const row: OrgRow = {
          id,
          name: data.name,
          slug: data.slug,
          logoUrl: data.logoUrl ?? null,
          brandConfig: null,
        };
        orgs.set(id, row);
        if (data.members?.create) {
          members.push({
            id: `mem_${seq++}`,
            organizationId: id,
            userId: data.members.create.userId,
            role: data.members.create.role,
          });
        }
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<OrgRow> }) => {
        const existing = orgs.get(where.id)!;
        const updated = { ...existing, ...data };
        orgs.set(where.id, updated);
        return updated;
      },
    },
    organizationMember: {
      findUnique: async ({
        where,
      }: {
        where: { organizationId_userId: { organizationId: string; userId: string } };
      }) => {
        const { organizationId, userId } = where.organizationId_userId;
        return (
          members.find((m) => m.organizationId === organizationId && m.userId === userId) ?? null
        );
      },
      findMany: async ({ where }: { where: { userId?: string; organizationId?: string } }) => {
        return members
          .filter(
            (m) =>
              (where.userId ? m.userId === where.userId : true) &&
              (where.organizationId ? m.organizationId === where.organizationId : true),
          )
          .map((m) => ({
            ...m,
            organization: orgs.get(m.organizationId)!,
          }));
      },
    },
    website: {
      findMany: async ({ where }: { where: { organizationId: string } }) => {
        return [...websites.values()].filter((w) => w.organizationId === where.organizationId);
      },
      findUnique: async ({
        where,
      }: {
        where: { organizationId_domain: { organizationId: string; domain: string } };
      }) => {
        const { organizationId, domain } = where.organizationId_domain;
        return (
          [...websites.values()].find(
            (w) => w.organizationId === organizationId && w.domain === domain,
          ) ?? null
        );
      },
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const w = websites.get(where.id);
        if (!w || w.organizationId !== where.organizationId) return null;
        return w;
      },
      create: async ({ data }: { data: Omit<WebsiteRow, "id"> }) => {
        const id = `web_${seq++}`;
        const row: WebsiteRow = { id, ...data };
        websites.set(id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<WebsiteRow> }) => {
        const existing = websites.get(where.id)!;
        const updated = { ...existing, ...data };
        websites.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        websites.delete(where.id);
      },
    },
    platformSetting: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: SettingRow;
        update: Partial<SettingRow>;
      }) => {
        const existing = settings.get(where.key);
        const row = existing ? { ...existing, ...update } : create;
        settings.set(where.key, row);
        return row;
      },
      findUnique: async ({ where }: { where: { key: string } }) => {
        return settings.get(where.key) ?? null;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditLogs.push(data);
        return data;
      },
    },
  } as unknown as PrismaClient;

  return { db, members, settings, auditLogs };
}

describe("RBAC permissions & role assignment", () => {
  it("enforces least-privilege permissions per role", () => {
    expect(hasPermission("OWNER", "organization:delete")).toBe(true);
    expect(hasPermission("ADMIN", "organization:delete")).toBe(false);
    expect(hasPermission("ADMIN", "websites:manage")).toBe(true);
    expect(hasPermission("MARKETING_MANAGER", "reports:send")).toBe(true);
    expect(hasPermission("MARKETING_MANAGER", "members:invite")).toBe(false);
    expect(hasPermission("ANALYST", "reports:preview")).toBe(true);
    expect(hasPermission("ANALYST", "websites:manage")).toBe(false);
    expect(hasPermission("CLIENT_VIEWER", "reports:read")).toBe(true);
    expect(hasPermission("CLIENT_VIEWER", "websites:read")).toBe(false);
  });

  it("prevents privilege escalation when assigning roles", () => {
    expect(canAssignRole("OWNER", "OWNER")).toBe(true);
    expect(canAssignRole("ADMIN", "OWNER")).toBe(false);
    expect(canAssignRole("ADMIN", "MARKETING_MANAGER")).toBe(true);
    expect(canAssignRole("MARKETING_MANAGER", "ANALYST")).toBe(false);
  });
});

describe("Cross-tenant isolation", () => {
  it("blocks Organization A user from reading, updating, or deleting Organization B resources", async () => {
    const { db, auditLogs } = createInMemoryDb();
    const orgService = new OrganizationService(db);
    const websiteService = new WebsiteService(db);

    const orgA = await orgService.create("user_a", { name: "Agency A", slug: "agency-a" });
    const orgB = await orgService.create("user_b", { name: "Agency B", slug: "agency-b" });

    const siteB = await websiteService.create("user_b", {
      organizationId: orgB.id,
      name: "Client B",
      domain: "https://www.client-b.com/home",
    });

    // Domain normalization check
    expect(siteB.domain).toBe("client-b.com");

    // User A cannot read or update Org B
    await expect(orgService.getById("user_a", orgB.id)).rejects.toThrow(ForbiddenError);
    await expect(orgService.update("user_a", orgB.id, { name: "Hacked" })).rejects.toThrow(
      ForbiddenError,
    );

    // User A cannot list or create websites in Org B
    await expect(websiteService.list("user_a", orgB.id)).rejects.toThrow(ForbiddenError);
    await expect(
      websiteService.create("user_a", {
        organizationId: orgB.id,
        name: "Injected",
        domain: "injected.com",
      }),
    ).rejects.toThrow(ForbiddenError);

    // IDOR check: User A passing their own orgA.id with siteB.id must get NotFoundError
    await expect(websiteService.getById("user_a", orgA.id, siteB.id)).rejects.toThrow(
      NotFoundError,
    );
    await expect(
      websiteService.update("user_a", orgA.id, siteB.id, { name: "Tampered" }),
    ).rejects.toThrow(NotFoundError);
    await expect(websiteService.delete("user_a", orgA.id, siteB.id)).rejects.toThrow(NotFoundError);

    // Duplicate domain in same org is rejected with ConflictError
    await expect(
      websiteService.create("user_b", {
        organizationId: orgB.id,
        name: "Duplicate",
        domain: "client-b.com",
      }),
    ).rejects.toThrow(ConflictError);

    // Audit trail recorded creation events
    expect(auditLogs.length).toBeGreaterThanOrEqual(3);
  });

  it("blocks ANALYST from mutating websites in their own organization", async () => {
    const { db, members } = createInMemoryDb();
    const orgService = new OrganizationService(db);
    const websiteService = new WebsiteService(db);

    const org = await orgService.create("owner_1", { name: "Advait Labs", slug: "advait-labs" });
    members.push({
      id: "mem_analyst",
      organizationId: org.id,
      userId: "analyst_1",
      role: "ANALYST",
    });

    // Analyst can read websites
    const list = await websiteService.list("analyst_1", org.id);
    expect(list).toEqual([]);

    // Analyst cannot create a website
    await expect(
      websiteService.create("analyst_1", {
        organizationId: org.id,
        name: "Advait",
        domain: "advaitlabs.com",
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describe("PlatformSettingService (encrypted DB settings)", () => {
  it("encrypts Google OAuth client secret at rest and decrypts accurately", async () => {
    const { db, settings } = createInMemoryDb();
    const cipher = createSecretCipher("b".repeat(64));
    const service = new PlatformSettingService(db, cipher);

    await service.setSecret(
      PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET,
      "GOCSPX-example-secret-value",
      { updatedBy: "admin_1" },
    );

    const rawRow = settings.get(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET);
    expect(rawRow?.encryptedValue).toBeDefined();
    expect(rawRow?.encryptedValue).not.toContain("GOCSPX-example-secret-value");

    const decrypted = await service.getSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET);
    expect(decrypted).toBe("GOCSPX-example-secret-value");
    expect(await service.hasSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET)).toBe(true);
    expect(await service.hasSecret("nonexistent.key")).toBe(false);
  });
});
