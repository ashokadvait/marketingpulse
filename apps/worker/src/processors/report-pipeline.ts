import type { Logger } from "@marketingpulse/config";
import { getConnector } from "@marketingpulse/connectors";
import { Prisma, type PrismaClient } from "@marketingpulse/database";
import {
  buildReportViewModel,
  dateToIsoCalendar,
  getTrailingMonthWindows,
  isoCalendarToUtcDate,
  type IntegrationService,
  type ManualReportInput,
} from "@marketingpulse/domain";
import { renderReportEmail } from "@marketingpulse/email";
import type { EmailDeliveryJobData } from "@marketingpulse/queue";
import type { Queue } from "bullmq";

export async function processReportRun(params: {
  db: PrismaClient;
  integrationService: IntegrationService;
  emailQueue: Queue<EmailDeliveryJobData>;
  logger: Logger;
  reportRunId: string;
  recipients?: string[];
  appUrl: string;
}): Promise<void> {
  const { db, integrationService, emailQueue, logger, reportRunId } = params;
  const log = logger.child({ reportRunId });

  const run = await db.reportRun.findUnique({
    where: { id: reportRunId },
    include: {
      website: {
        include: {
          organization: true,
          integrations: {
            where: { status: { not: "DISCONNECTED" } },
            include: { resources: { where: { selected: true } } },
          },
        },
      },
      template: true,
      schedule: true,
    },
  });

  if (!run) {
    log.warn("ReportRun not found, skipping");
    return;
  }

  await db.reportRun.update({
    where: { id: run.id },
    data: { status: "COLLECTING", startedAt: new Date(), error: null },
  });

  const periodEndIso = dateToIsoCalendar(run.periodEnd);
  const trendWindows = getTrailingMonthWindows(periodEndIso, run.trendMonths);
  const fullRange = {
    startDate: trendWindows[0]!.range.startDate,
    endDate: trendWindows[trendWindows.length - 1]!.range.endDate,
  };

  log.info("Collecting provider metrics", {
    websiteId: run.websiteId,
    range: fullRange,
    integrationCount: run.website.integrations.length,
  });

  let failedCount = 0;
  let succeededCount = 0;

  // Clear previous tasks/snapshots if this run is being retried
  await db.reportRunTask.deleteMany({ where: { reportRunId: run.id } });
  await db.metricSnapshot.deleteMany({ where: { reportRunId: run.id } });

  for (const integration of run.website.integrations) {
    for (const resource of integration.resources) {
      const task = await db.reportRunTask.create({
        data: {
          reportRunId: run.id,
          provider: integration.provider,
          integrationId: integration.id,
          resourceId: resource.externalId,
          status: "RUNNING",
          attempts: 1,
          startedAt: new Date(),
        },
      });

      try {
        const baseAuth = await integrationService.getConnectorAuthContext(
          integration.oauthConnectionId,
        );
        const resMeta = (resource.metadata as Record<string, unknown> | null) ?? null;
        const authContext = {
          ...baseAuth,
          ...(typeof resMeta?.loginCustomerId === "string"
            ? { googleAdsLoginCustomerId: resMeta.loginCustomerId }
            : {}),
        };
        const connector = getConnector(integration.provider);
        const metrics = await connector.fetchMetrics(authContext, resource.externalId, fullRange, {
          settings: (integration.settings as Record<string, unknown> | null) ?? undefined,
        });

        if (metrics.length > 0) {
          await db.metricSnapshot.createMany({
            data: metrics.map((m) => ({
              reportRunId: run.id,
              provider: m.provider,
              resourceId: m.resourceId,
              metricKey: m.metricKey,
              value: new Prisma.Decimal(m.value),
              unit: m.unit,
              currency: m.currency ?? null,
              dimensions: (m.dimensions ?? undefined) as Prisma.InputJsonValue | undefined,
              observationDate: m.observationDate ? isoCalendarToUtcDate(m.observationDate) : null,
              sourceFetchedAt: new Date(m.sourceFetchedAt),
              isFinal: m.isFinal,
            })),
          });
        }

        await db.reportRunTask.update({
          where: { id: task.id },
          data: {
            status: "SUCCEEDED",
            freshness: "FINAL",
            completedAt: new Date(),
          },
        });

        await db.integration.update({
          where: { id: integration.id },
          data: { lastSyncAt: new Date(), lastError: null, status: "CONNECTED" },
        });

        succeededCount++;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Provider collection failed";
        log.error("Provider collection failed (continuing with remaining providers)", {
          provider: integration.provider,
          resourceId: resource.externalId,
          error: errorMsg,
        });

        await db.reportRunTask.update({
          where: { id: task.id },
          data: {
            status: "FAILED",
            error: errorMsg.slice(0, 500),
            completedAt: new Date(),
          },
        });

        failedCount++;
      }
    }
  }

  // PROCESSING -> build canonical ReportViewModel
  await db.reportRun.update({
    where: { id: run.id },
    data: { status: "PROCESSING" },
  });

  const [snapshots, tasks] = await Promise.all([
    db.metricSnapshot.findMany({ where: { reportRunId: run.id } }),
    db.reportRunTask.findMany({ where: { reportRunId: run.id } }),
  ]);

  const theme =
    (run.template.theme as { primaryColor?: string; accentColor?: string } | null) ?? null;
  const viewModel = buildReportViewModel({
    organizationName: run.website.organization.name,
    websiteName: run.website.name,
    websiteDomain: run.website.domain,
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    trendMonths: run.trendMonths,
    theme,
    snapshots,
    tasks,
    manualInput: (run.manualInput as ManualReportInput | null) ?? null,
    webReportUrl: `${params.appUrl.replace(/\/$/, "")}/dashboard`,
  });

  // GENERATING -> render HTML + plain text
  await db.reportRun.update({
    where: { id: run.id },
    data: {
      status: "GENERATING",
      warnings: viewModel.warnings as Prisma.InputJsonValue,
    },
  });

  const rendered = renderReportEmail(viewModel);

  await db.report.upsert({
    where: { reportRunId: run.id },
    create: {
      reportRunId: run.id,
      subject: rendered.subject,
      htmlContent: rendered.html,
      textContent: rendered.text,
      viewModelJson: viewModel as unknown as Prisma.InputJsonValue,
      contentHash: rendered.contentHash,
    },
    update: {
      subject: rendered.subject,
      htmlContent: rendered.html,
      textContent: rendered.text,
      viewModelJson: viewModel as unknown as Prisma.InputJsonValue,
      contentHash: rendered.contentHash,
      generatedAt: new Date(),
    },
  });

  const isPartial = failedCount > 0 && succeededCount > 0;
  const allFailed = failedCount > 0 && succeededCount === 0;

  if (allFailed) {
    await db.reportRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        error: "All connected providers failed to collect metrics.",
        completedAt: new Date(),
      },
    });
    return;
  }

  // Decide whether to auto-send (for SCHEDULED or MANUAL_SEND runs)
  const policy = (run.schedule?.completenessPolicy as {
    allowPartialDelivery?: boolean;
  } | null) ?? {
    allowPartialDelivery: false,
  };
  const recipients = params.recipients ?? run.schedule?.recipients ?? [];
  const shouldSend =
    recipients.length > 0 &&
    (run.deliveryMode === "MANUAL_SEND" ||
      (run.deliveryMode === "SCHEDULED" && (!isPartial || Boolean(policy.allowPartialDelivery))));

  if (shouldSend) {
    await db.reportRun.update({
      where: { id: run.id },
      data: { status: "SENDING" },
    });

    for (const recipient of recipients) {
      await emailQueue.add(
        "send-recipient",
        { reportRunId: run.id, recipient },
        { jobId: `send-${run.id}-${recipient}` },
      );
    }
    log.info("Enqueued email delivery jobs", { recipientCount: recipients.length });
  } else {
    await db.reportRun.update({
      where: { id: run.id },
      data: {
        status: isPartial ? "PARTIAL" : "READY",
        completedAt: new Date(),
      },
    });
    log.info("Report ready for preview", { status: isPartial ? "PARTIAL" : "READY" });
  }
}
