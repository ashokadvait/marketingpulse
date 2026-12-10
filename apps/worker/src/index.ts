import { Worker } from "bullmq";
import { createLogger, createSecretCipher, getServerEnv } from "@marketingpulse/config";
import { prisma } from "@marketingpulse/database";
import { IntegrationService } from "@marketingpulse/domain";
import { createEmailProvider } from "@marketingpulse/email";
import {
  createEmailDeliveryQueue,
  createRedisConnection,
  createReportCollectionQueue,
  createScheduleDispatchQueue,
  QUEUE_NAMES,
  type EmailDeliveryJobData,
  type ReportPipelineJobData,
} from "@marketingpulse/queue";
import { processEmailDelivery } from "./processors/email-delivery";
import { processReportRun } from "./processors/report-pipeline";
import { dispatchDueSchedules } from "./processors/schedule-dispatch";

async function main() {
  const env = getServerEnv();
  const logger = createLogger("worker", env.LOG_LEVEL);
  const cipher = createSecretCipher(env.ENCRYPTION_MASTER_KEY);
  const integrationService = new IntegrationService(prisma, cipher, env.APP_URL);
  const resolveEmailProvider = async (organizationId: string) => {
    if (env.EMAIL_PROVIDER === "gmail") {
      const gmail = await integrationService.getGmailSendContext(organizationId);
      const fromEmail = gmail.accountEmail
        ? `"${gmail.organizationName}" <${gmail.accountEmail}>`
        : env.EMAIL_FROM;
      return {
        provider: createEmailProvider({
          provider: "gmail",
          gmailAccessToken: gmail.accessToken,
          gmailFromEmail: fromEmail,
        }),
        fromEmail,
      };
    }
    return {
      provider: createEmailProvider({
        provider: env.EMAIL_PROVIDER,
        resendApiKey: env.RESEND_API_KEY,
      }),
      fromEmail: env.EMAIL_FROM,
    };
  };

  logger.info("Starting MarketingPulse worker process", {
    nodeEnv: env.NODE_ENV,
    emailProvider: env.EMAIL_PROVIDER,
  });

  await prisma.$queryRaw`SELECT 1`;
  logger.info("PostgreSQL connection verified");

  if (!env.REDIS_URL) {
    throw new Error("REDIS_URL is required to run the standalone BullMQ worker");
  }
  const connection = createRedisConnection(env.REDIS_URL);
  const pong = await connection.ping();
  if (pong !== "PONG") {
    throw new Error(`Unexpected Redis PING response: ${pong}`);
  }
  logger.info("Redis connection verified");

  const collectionQueue = createReportCollectionQueue(connection);
  const emailQueue = createEmailDeliveryQueue(connection);
  const scheduleQueue = createScheduleDispatchQueue(connection);

  // Register repeatable schedule check every 5 minutes
  await scheduleQueue.upsertJobScheduler(
    "dispatch-due-schedules",
    { every: 5 * 60 * 1000 },
    { name: "dispatch-due-schedules", data: {} },
  );

  const scheduleWorker = new Worker(
    QUEUE_NAMES.SCHEDULE_DISPATCH,
    async () => {
      const count = await dispatchDueSchedules({
        db: prisma,
        collectionQueue,
        logger,
      });
      return { dispatched: count };
    },
    { connection, concurrency: 1 },
  );

  const collectionWorker = new Worker<ReportPipelineJobData>(
    QUEUE_NAMES.REPORT_COLLECTION,
    async (job) => {
      await processReportRun({
        db: prisma,
        integrationService,
        emailQueue,
        logger,
        reportRunId: job.data.reportRunId,
        recipients: job.data.recipients,
        appUrl: env.APP_URL,
      });
      return { ok: true };
    },
    { connection, concurrency: 3 },
  );

  const emailWorker = new Worker<EmailDeliveryJobData>(
    QUEUE_NAMES.EMAIL_DELIVERY,
    async (job) => {
      await processEmailDelivery({
        db: prisma,
        resolveEmailProvider,
        logger,
        reportRunId: job.data.reportRunId,
        recipient: job.data.recipient,
      });
      return { ok: true };
    },
    { connection, concurrency: 5 },
  );

  const maintenanceWorker = new Worker(
    QUEUE_NAMES.MAINTENANCE,
    async (job) => {
      logger.info("Running maintenance cleanup", { jobId: job.id });
      const deletedStates = await prisma.oAuthState.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
      return { deletedExpiredOAuthStates: deletedStates.count };
    },
    { connection, concurrency: 1 },
  );

  const workers = [scheduleWorker, collectionWorker, emailWorker, maintenanceWorker];
  for (const w of workers) {
    w.on("failed", (job, err) => {
      logger.error("Worker job failed", {
        queue: w.name,
        jobId: job?.id,
        error: err.message,
      });
    });
  }

  logger.info("All BullMQ workers ready", {
    queues: workers.map((w) => w.name),
  });

  const shutdown = async (signal: string) => {
    logger.info("Shutting down workers gracefully", { signal });
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([collectionQueue.close(), emailQueue.close(), scheduleQueue.close()]);
    connection.disconnect();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify({ level: "error", service: "worker", message }));
  process.exit(1);
});
