import { createSecretCipher, getServerEnv } from "@marketingpulse/config";
import { prisma } from "@marketingpulse/database";
import {
  IntegrationService,
  OrganizationService,
  PlatformSettingService,
  ReportService,
  WebsiteService,
} from "@marketingpulse/domain";
import {
  createEmailDeliveryQueue,
  createRedisConnection,
  createReportCollectionQueue,
} from "@marketingpulse/queue";

export function getServices() {
  const env = getServerEnv();
  const cipher = createSecretCipher(env.ENCRYPTION_MASTER_KEY);
  return {
    env,
    cipher,
    organizations: new OrganizationService(prisma),
    websites: new WebsiteService(prisma),
    settings: new PlatformSettingService(prisma, cipher),
    integrations: new IntegrationService(prisma, cipher, env.APP_URL),
    reports: new ReportService(prisma),
  };
}

export async function enqueueReportRun(reportRunId: string, recipients?: string[]) {
  const env = getServerEnv();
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
  const connection = createRedisConnection(env.REDIS_URL);
  const queue = createEmailDeliveryQueue(connection);
  try {
    for (const recipient of recipients) {
      await queue.add(
        "send-recipient",
        { reportRunId, recipient },
        { jobId: `send-${reportRunId}-${recipient}` },
      );
    }
  } finally {
    await queue.close();
    connection.disconnect();
  }
}

