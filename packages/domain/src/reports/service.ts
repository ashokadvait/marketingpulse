import { createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient, ReportFrequency } from "@marketingpulse/database";
import { z } from "zod";
import { recordAuditLog } from "../audit/service";
import { requireOrganizationMember } from "../auth/rbac";
import { ConflictError, NotFoundError } from "../errors";
import { CALCULATION_VERSION } from "../metrics/calculator";
import {
  getEqualLengthComparisonRange,
  getPreviousCompletedMonth,
  isoCalendarToUtcDate,
} from "../metrics/periods";

export const DEFAULT_TEMPLATE_SECTIONS = [
  { type: "executive_summary", enabled: true },
  { type: "gsc", enabled: true },
  { type: "ga4", enabled: true },
  { type: "google_ads", enabled: true },
  { type: "google_business", enabled: true },
  { type: "work_summary", enabled: true },
  { type: "data_notes", enabled: true },
];

export const DEFAULT_TEMPLATE_THEME = {
  primaryColor: "#0d1821",
  accentColor: "#2874A6",
};

export const createReportRunSchema = z.object({
  organizationId: z.string().min(1),
  websiteId: z.string().min(1),
  templateId: z.string().optional(),
  period: z
    .object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      timezone: z.string().optional(),
    })
    .optional(),
  comparisonPeriod: z
    .object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .optional(),
  trendMonths: z.number().int().min(1).max(6).default(3),
  deliveryMode: z.enum(["PREVIEW", "MANUAL_SEND", "SCHEDULED"]).default("PREVIEW"),
  idempotencyKey: z.string().min(4).max(160).optional(),
  manualInput: z
    .object({
      siteHealthScore: z.number().min(0).max(100).optional(),
      siteHealthDeltaPts: z.number().min(-100).max(100).optional(),
      workSummaryCompleted: z.array(z.string().max(300)).optional(),
      workSummaryNextActions: z.array(z.string().max(300)).optional(),
    })
    .optional(),
});

export const createScheduleSchema = z.object({
  organizationId: z.string().min(1),
  websiteId: z.string().min(1),
  templateId: z.string().optional(),
  name: z.string().trim().min(2).max(120),
  frequency: z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "CUSTOM"]).default("MONTHLY"),
  cronExpression: z.string().optional(),
  timezone: z.string().default("Asia/Kolkata"),
  recipients: z.array(z.string().email()).min(1),
  enabled: z.boolean().default(true),
  completenessPolicy: z
    .object({
      allowPartialDelivery: z.boolean().default(false),
    })
    .default({ allowPartialDelivery: false }),
});

export function computeNextRunAt(frequency: ReportFrequency, from = new Date()): Date {
  const next = new Date(from.getTime());
  if (frequency === "WEEKLY") {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }
  if (frequency === "QUARTERLY") {
    next.setUTCMonth(next.getUTCMonth() + 3, 2);
    next.setUTCHours(4, 0, 0, 0);
    return next;
  }
  // Default MONTHLY: 2nd day of next month at 04:00 UTC (~09:30 IST) to allow finalized GSC data
  next.setUTCMonth(next.getUTCMonth() + 1, 2);
  next.setUTCHours(4, 0, 0, 0);
  return next;
}

export class ReportService {
  constructor(private readonly db: PrismaClient) {}

  async ensureDefaultTemplate(organizationId: string) {
    const existing = await this.db.reportTemplate.findFirst({
      where: { organizationId, isDefault: true },
    });
    if (existing) return existing;

    return this.db.reportTemplate.create({
      data: {
        organizationId,
        name: "Monthly Website Performance Report",
        version: 1,
        sections: DEFAULT_TEMPLATE_SECTIONS,
        theme: DEFAULT_TEMPLATE_THEME,
        isDefault: true,
      },
    });
  }

  async createReportRun(userId: string, rawInput: z.input<typeof createReportRunSchema>) {
    const input = createReportRunSchema.parse(rawInput);
    await requireOrganizationMember(this.db, userId, input.organizationId, "reports:preview");

    const website = await this.db.website.findFirst({
      where: { id: input.websiteId, organizationId: input.organizationId },
    });
    if (!website) throw new NotFoundError("Website not found");

    const template = input.templateId
      ? await this.db.reportTemplate.findFirst({
          where: { id: input.templateId, organizationId: input.organizationId },
        })
      : await this.ensureDefaultTemplate(input.organizationId);
    if (!template) throw new NotFoundError("Report template not found");

    const timezone = input.period?.timezone ?? website.timezone;
    const defaultMonth = getPreviousCompletedMonth(timezone);
    const periodStartIso = input.period?.startDate ?? defaultMonth.range.startDate;
    const periodEndIso = input.period?.endDate ?? defaultMonth.range.endDate;

    const compRange =
      input.comparisonPeriod ??
      getEqualLengthComparisonRange({ startDate: periodStartIso, endDate: periodEndIso });

    const idempotencyKey =
      input.idempotencyKey ??
      `manual-${website.id}-${periodStartIso}-${periodEndIso}-${Date.now()}`;

    const existing = await this.db.reportRun.findUnique({ where: { idempotencyKey } });
    if (existing) {
      throw new ConflictError("A report run with this idempotencyKey already exists");
    }

    const run = await this.db.reportRun.create({
      data: {
        websiteId: website.id,
        templateId: template.id,
        idempotencyKey,
        status: "QUEUED",
        deliveryMode: input.deliveryMode,
        periodStart: isoCalendarToUtcDate(periodStartIso),
        periodEnd: isoCalendarToUtcDate(periodEndIso),
        comparisonStart: isoCalendarToUtcDate(compRange.startDate),
        comparisonEnd: isoCalendarToUtcDate(compRange.endDate),
        trendMonths: input.trendMonths,
        timezone,
        calculationVersion: CALCULATION_VERSION,
        triggeredBy: userId,
        manualInput: (input.manualInput ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    await recordAuditLog(this.db, {
      organizationId: input.organizationId,
      actorUserId: userId,
      action: "report.run_created",
      entityType: "ReportRun",
      entityId: run.id,
      metadata: { websiteId: website.id, periodStartIso, periodEndIso },
    });

    return run;
  }

  async listReportRuns(userId: string, organizationId: string, websiteId?: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "reports:read");

    return this.db.reportRun.findMany({
      where: {
        website: { organizationId },
        ...(websiteId ? { websiteId } : {}),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        tasks: true,
        report: { select: { id: true, subject: true, generatedAt: true } },
        deliveries: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getReportRun(userId: string, organizationId: string, reportRunId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "reports:read");

    const run = await this.db.reportRun.findFirst({
      where: { id: reportRunId, website: { organizationId } },
      include: {
        website: true,
        template: true,
        tasks: true,
        report: true,
        deliveries: true,
      },
    });

    if (!run) throw new NotFoundError("Report run not found");
    return run;
  }

  async createShareLink(
    userId: string,
    organizationId: string,
    reportRunId: string,
    expiresInDays = 30,
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "reports:send");

    const run = await this.db.reportRun.findFirst({
      where: { id: reportRunId, website: { organizationId } },
      include: { report: true },
    });
    if (!run?.report) throw new NotFoundError("Generated report not found");

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

    const shareLink = await this.db.reportShareLink.create({
      data: {
        reportId: run.report.id,
        tokenHash,
        expiresAt,
        createdByUserId: userId,
      },
    });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "report.share_link_created",
      entityType: "ReportShareLink",
      entityId: shareLink.id,
      metadata: { reportRunId, expiresAt },
    });

    return { shareLinkId: shareLink.id, token: rawToken, expiresAt };
  }

  async resolveShareLink(rawToken: string) {
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const link = await this.db.reportShareLink.findUnique({
      where: { tokenHash },
      include: {
        report: {
          include: {
            reportRun: {
              include: { website: { include: { organization: true } } },
            },
          },
        },
      },
    });

    if (!link || link.revokedAt) return null;
    if (link.expiresAt && link.expiresAt < new Date()) return null;
    return link.report;
  }

  async createSchedule(userId: string, rawInput: z.input<typeof createScheduleSchema>) {
    const input = createScheduleSchema.parse(rawInput);
    await requireOrganizationMember(this.db, userId, input.organizationId, "schedules:manage");

    const website = await this.db.website.findFirst({
      where: { id: input.websiteId, organizationId: input.organizationId },
    });
    if (!website) throw new NotFoundError("Website not found");

    const template = input.templateId
      ? await this.db.reportTemplate.findFirst({
          where: { id: input.templateId, organizationId: input.organizationId },
        })
      : await this.ensureDefaultTemplate(input.organizationId);
    if (!template) throw new NotFoundError("Report template not found");

    const schedule = await this.db.reportSchedule.create({
      data: {
        websiteId: website.id,
        templateId: template.id,
        name: input.name,
        frequency: input.frequency,
        cronExpression: input.cronExpression ?? null,
        timezone: input.timezone,
        recipients: input.recipients,
        enabled: input.enabled,
        completenessPolicy: input.completenessPolicy,
        nextRunAt: computeNextRunAt(input.frequency),
      },
    });

    await recordAuditLog(this.db, {
      organizationId: input.organizationId,
      actorUserId: userId,
      action: "schedule.created",
      entityType: "ReportSchedule",
      entityId: schedule.id,
      metadata: { websiteId: website.id, frequency: schedule.frequency },
    });

    return schedule;
  }

  async listSchedules(userId: string, organizationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "reports:read");

    return this.db.reportSchedule.findMany({
      where: { website: { organizationId } },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        template: { select: { id: true, name: true, version: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async updateSchedule(
    userId: string,
    organizationId: string,
    scheduleId: string,
    patch: { enabled?: boolean; recipients?: string[]; name?: string },
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "schedules:manage");

    const existing = await this.db.reportSchedule.findFirst({
      where: { id: scheduleId, website: { organizationId } },
    });
    if (!existing) throw new NotFoundError("Schedule not found");

    return this.db.reportSchedule.update({
      where: { id: existing.id },
      data: {
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.recipients !== undefined ? { recipients: patch.recipients } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
      },
    });
  }

  async deleteSchedule(userId: string, organizationId: string, scheduleId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "schedules:manage");

    const existing = await this.db.reportSchedule.findFirst({
      where: { id: scheduleId, website: { organizationId } },
    });
    if (!existing) throw new NotFoundError("Schedule not found");

    await this.db.reportSchedule.delete({ where: { id: existing.id } });
  }
}

