import { after } from "next/server";
import { createLogger, createSecretCipher, getServerEnv } from "@marketingpulse/config";
import { getConnector } from "@marketingpulse/connectors";
import { Prisma, prisma } from "@marketingpulse/database";
import {
  buildReportViewModel,
  dateToIsoCalendar,
  getTrailingMonthWindows,
  IntegrationService,
  isoCalendarToUtcDate,
  OrganizationService,
  PlatformSettingService,
  ReportService,
  WebsiteService,
  type ManualReportInput,
} from "@marketingpulse/domain";
import { createEmailProvider, renderReportEmail } from "@marketingpulse/email";
import {
  createEmailDeliveryQueue,
  createRedisConnection,
  createReportCollectionQueue,
} from "@marketingpulse/queue";

function resolveAppUrl(envAppUrl: string): string {
  if (envAppUrl && envAppUrl !== "http://localhost:3000") return envAppUrl;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return envAppUrl;
}

export function getServices() {
  const env = getServerEnv();
  const appUrl = resolveAppUrl(env.APP_URL);
  const cipher = createSecretCipher(env.ENCRYPTION_MASTER_KEY);
  return {
    env: { ...env, APP_URL: appUrl },
    cipher,
    organizations: new OrganizationService(prisma),
    websites: new WebsiteService(prisma),
    settings: new PlatformSettingService(prisma, cipher),
    integrations: new IntegrationService(prisma, cipher, appUrl),
    reports: new ReportService(prisma),
  };
}

async function runReportPipelineInline(reportRunId: string, recipients?: string[]) {
  const { env, integrations } = getServices();
  const logger = createLogger("web-inline-runner", env.LOG_LEVEL).child({ reportRunId });

  const run = await prisma.reportRun.findUnique({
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
  if (!run) return;

  await prisma.reportRun.update({
    where: { id: run.id },
    data: { status: "COLLECTING", startedAt: new Date(), error: null },
  });

  const periodEndIso = dateToIsoCalendar(run.periodEnd);
  const trendWindows = getTrailingMonthWindows(periodEndIso, run.trendMonths);
  const fullRange = {
    startDate: trendWindows[0]!.range.startDate,
    endDate: trendWindows[trendWindows.length - 1]!.range.endDate,
  };

  let failedCount = 0;
  let succeededCount = 0;

  await prisma.reportRunTask.deleteMany({ where: { reportRunId: run.id } });
  await prisma.metricSnapshot.deleteMany({ where: { reportRunId: run.id } });

  for (const integration of run.website.integrations) {
    for (const resource of integration.resources) {
      const task = await prisma.reportRunTask.create({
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
        const baseAuth = await integrations.getConnectorAuthContext(integration.oauthConnectionId);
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
          await prisma.metricSnapshot.createMany({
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

        await prisma.reportRunTask.update({
          where: { id: task.id },
          data: { status: "SUCCEEDED", freshness: "FINAL", completedAt: new Date() },
        });
        succeededCount++;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Provider collection failed";
        logger.error("Inline provider collection failed", {
          provider: integration.provider,
          error: errorMsg,
        });
        await prisma.reportRunTask.update({
          where: { id: task.id },
          data: { status: "FAILED", error: errorMsg.slice(0, 500), completedAt: new Date() },
        });
        failedCount++;
      }
    }
  }

  const [snapshots, tasks] = await Promise.all([
    prisma.metricSnapshot.findMany({ where: { reportRunId: run.id } }),
    prisma.reportRunTask.findMany({ where: { reportRunId: run.id } }),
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
    webReportUrl: `${env.APP_URL.replace(/\/$/, "")}/dashboard`,
  });

  const rendered = renderReportEmail(viewModel);

  await prisma.report.upsert({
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
    await prisma.reportRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        warnings: viewModel.warnings as Prisma.InputJsonValue,
        error: "All connected providers failed to collect metrics.",
        completedAt: new Date(),
      },
    });
    return;
  }

  await prisma.reportRun.update({
    where: { id: run.id },
    data: {
      status: isPartial ? "PARTIAL" : "READY",
      warnings: viewModel.warnings as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });

  if (recipients?.length) {
    await sendEmailsInline(run.id, recipients);
  }
}

async function sendEmailsInline(reportRunId: string, recipients: string[]) {
  const { env, integrations } = getServices();

  const run = await prisma.reportRun.findUnique({
    where: { id: reportRunId },
    include: {
      report: true,
      tasks: true,
      website: { select: { organizationId: true } },
    },
  });
  if (!run?.report) return;

  let emailProvider;
  let emailFrom = env.EMAIL_FROM;
  if (env.EMAIL_PROVIDER === "gmail") {
    const gmail = await integrations.getGmailSendContext(run.website.organizationId);
    emailFrom = gmail.accountEmail
      ? `"${gmail.organizationName}" <${gmail.accountEmail}>`
      : env.EMAIL_FROM;
    emailProvider = createEmailProvider({
      provider: "gmail",
      gmailAccessToken: gmail.accessToken,
      gmailFromEmail: emailFrom,
    });
  } else {
    emailProvider = createEmailProvider({
      provider: env.EMAIL_PROVIDER,
      resendApiKey: env.RESEND_API_KEY,
    });
  }

  for (const recipient of recipients) {
    const delivery = await prisma.emailDelivery.upsert({
      where: { reportRunId_recipient: { reportRunId, recipient } },
      create: { reportRunId, recipient, status: "PENDING", attemptCount: 0 },
      update: {},
    });
    const isConsoleDryRun = delivery.providerMessageId?.startsWith("console_") ?? false;
    if (
      (delivery.status === "SUBMITTED" || delivery.status === "DELIVERED") &&
      !(isConsoleDryRun && emailProvider.name !== "console")
    ) {
      continue;
    }

    try {
      const result = await emailProvider.send({
        from: emailFrom,
        to: [recipient],
        subject: run.report.subject,
        html: run.report.htmlContent,
        text: run.report.textContent,
        idempotencyKey: `${reportRunId}:${recipient}:${delivery.attemptCount + 1}`,
      });
      await prisma.emailDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "SUBMITTED",
          providerMessageId: result.providerMessageId,
          attemptCount: { increment: 1 },
          submittedAt: new Date(),
          error: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Email send failed";
      await prisma.emailDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "FAILED",
          attemptCount: { increment: 1 },
          error: msg.slice(0, 500),
        },
      });
    }
  }

  const deliveries = await prisma.emailDelivery.findMany({ where: { reportRunId } });
  const anyFailed = deliveries.some((d) => d.status === "FAILED" || d.status === "BOUNCED");
  const anyTaskFailed = run.tasks.some((t) => t.status === "FAILED");
  const anySucceeded = deliveries.some((d) => d.status === "SUBMITTED" || d.status === "DELIVERED");
  await prisma.reportRun.update({
    where: { id: reportRunId },
    data: {
      status: !anySucceeded ? "FAILED" : anyFailed || anyTaskFailed ? "PARTIAL" : "SENT",
      completedAt: new Date(),
    },
  });
}

export async function enqueueReportRun(reportRunId: string, recipients?: string[]) {
  const env = getServerEnv();
  if (!env.REDIS_URL || env.RUN_JOBS_INLINE === "true") {
    after(async () => {
      await runReportPipelineInline(reportRunId, recipients);
    });
    return;
  }

  const connection = createRedisConnection(env.REDIS_URL);
  const queue = createReportCollectionQueue(connection);
  try {
    await queue.add(
      "collect-report-run",
      { reportRunId, recipients },
      { jobId: `collect-${reportRunId}` },
    );
  } finally {
    await queue.close();
    connection.disconnect();
  }
}

export async function enqueueEmailDeliveries(reportRunId: string, recipients: string[]) {
  const env = getServerEnv();
  if (!env.REDIS_URL || env.RUN_JOBS_INLINE === "true") {
    after(async () => {
      await sendEmailsInline(reportRunId, recipients);
    });
    return;
  }

  const connection = createRedisConnection(env.REDIS_URL);
  const queue = createEmailDeliveryQueue(connection);
  try {
    const ts = Date.now();
    for (const recipient of recipients) {
      await queue.add(
        "send-recipient",
        { reportRunId, recipient },
        { jobId: `send-${reportRunId}-${recipient}-${ts}` },
      );
    }
  } finally {
    await queue.close();
    connection.disconnect();
  }
}
