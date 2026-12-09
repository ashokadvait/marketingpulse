import type { Logger } from "@marketingpulse/config";
import type { PrismaClient } from "@marketingpulse/database";
import {
  CALCULATION_VERSION,
  computeNextRunAt,
  getEqualLengthComparisonRange,
  getPreviousCompletedMonth,
  isoCalendarToUtcDate,
} from "@marketingpulse/domain";
import type { ReportPipelineJobData } from "@marketingpulse/queue";
import type { Queue } from "bullmq";

export async function dispatchDueSchedules(params: {
  db: PrismaClient;
  collectionQueue: Queue<ReportPipelineJobData>;
  logger: Logger;
}): Promise<number> {
  const { db, collectionQueue, logger } = params;
  const now = new Date();

  const dueSchedules = await db.reportSchedule.findMany({
    where: {
      enabled: true,
      nextRunAt: { lte: now },
    },
    include: { website: true },
    take: 50,
  });

  let dispatched = 0;

  for (const schedule of dueSchedules) {
    const monthWindow = getPreviousCompletedMonth(schedule.timezone, now);
    const compRange = getEqualLengthComparisonRange(monthWindow.range);
    const idempotencyKey = `schedule-${schedule.id}-${monthWindow.range.startDate}-${monthWindow.range.endDate}`;

    const existing = await db.reportRun.findUnique({ where: { idempotencyKey } });
    if (!existing) {
      const run = await db.reportRun.create({
        data: {
          websiteId: schedule.websiteId,
          templateId: schedule.templateId,
          scheduleId: schedule.id,
          idempotencyKey,
          status: "QUEUED",
          deliveryMode: "SCHEDULED",
          periodStart: isoCalendarToUtcDate(monthWindow.range.startDate),
          periodEnd: isoCalendarToUtcDate(monthWindow.range.endDate),
          comparisonStart: isoCalendarToUtcDate(compRange.startDate),
          comparisonEnd: isoCalendarToUtcDate(compRange.endDate),
          trendMonths: 3,
          timezone: schedule.timezone,
          calculationVersion: CALCULATION_VERSION,
        },
      });

      await collectionQueue.add(
        "collect-report-run",
        { reportRunId: run.id, recipients: schedule.recipients },
        { jobId: `collect-${run.id}` },
      );
      dispatched++;
      logger.info("Dispatched scheduled report run", {
        scheduleId: schedule.id,
        reportRunId: run.id,
      });
    }

    await db.reportSchedule.update({
      where: { id: schedule.id },
      data: {
        lastRunAt: now,
        nextRunAt: computeNextRunAt(schedule.frequency, now),
      },
    });
  }

  return dispatched;
}

