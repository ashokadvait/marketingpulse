import { Queue } from "bullmq";
import IORedis from "ioredis";

export function createRedisConnection(redisUrl: string): IORedis {
  return new IORedis(redisUrl, {
    // Required by BullMQ workers
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export const QUEUE_NAMES = {
  SCHEDULE_DISPATCH: "schedule-dispatch",
  REPORT_COLLECTION: "report-collection",
  REPORT_PROCESSING: "report-processing",
  REPORT_GENERATION: "report-generation",
  EMAIL_DELIVERY: "email-delivery",
  MAINTENANCE: "maintenance",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export type ReportPipelineJobData = {
  reportRunId: string;
  recipients?: string[];
};

export type EmailDeliveryJobData = {
  reportRunId: string;
  recipient: string;
};

export function createReportCollectionQueue(connection: IORedis) {
  return new Queue<ReportPipelineJobData>(QUEUE_NAMES.REPORT_COLLECTION, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 500,
      removeOnFail: 1000,
    },
  });
}

export function createEmailDeliveryQueue(connection: IORedis) {
  return new Queue<EmailDeliveryJobData>(QUEUE_NAMES.EMAIL_DELIVERY, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 3000 },
      removeOnComplete: 1000,
      removeOnFail: 2000,
    },
  });
}

export function createScheduleDispatchQueue(connection: IORedis) {
  return new Queue(QUEUE_NAMES.SCHEDULE_DISPATCH, {
    connection,
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  });
}
