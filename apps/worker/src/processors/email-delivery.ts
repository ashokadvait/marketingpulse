import type { Logger } from "@marketingpulse/config";
import type { PrismaClient } from "@marketingpulse/database";
import type { EmailProvider } from "@marketingpulse/email";

export async function processEmailDelivery(params: {
  db: PrismaClient;
  emailProvider: EmailProvider;
  emailFrom: string;
  logger: Logger;
  reportRunId: string;
  recipient: string;
}): Promise<void> {
  const { db, emailProvider, emailFrom, logger, reportRunId, recipient } = params;
  const log = logger.child({ reportRunId, recipient });

  const run = await db.reportRun.findUnique({
    where: { id: reportRunId },
    include: { report: true, tasks: true },
  });

  if (!run?.report) {
    log.warn("Cannot send email: generated report missing");
    return;
  }

  // Idempotent recipient delivery record
  const delivery = await db.emailDelivery.upsert({
    where: { reportRunId_recipient: { reportRunId, recipient } },
    create: {
      reportRunId,
      recipient,
      status: "PENDING",
      attemptCount: 0,
    },
    update: {},
  });

  // Never duplicate an already submitted/delivered email
  if (delivery.status === "SUBMITTED" || delivery.status === "DELIVERED") {
    log.info("Skipping duplicate email delivery", { status: delivery.status });
    return;
  }

  try {
    const result = await emailProvider.send({
      from: emailFrom,
      to: [recipient],
      subject: run.report.subject,
      html: run.report.htmlContent,
      text: run.report.textContent,
      idempotencyKey: `${reportRunId}:${recipient}`,
    });

    await db.emailDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "SUBMITTED",
        providerMessageId: result.providerMessageId,
        attemptCount: { increment: 1 },
        submittedAt: new Date(),
        error: null,
      },
    });

    log.info("Email submitted to provider", { providerMessageId: result.providerMessageId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Email send failed";
    await db.emailDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "FAILED",
        attemptCount: { increment: 1 },
        error: msg.slice(0, 500),
      },
    });
    log.error("Email delivery failed", { error: msg });
    throw err;
  } finally {
    // Recompute ReportRun terminal status once no deliveries remain PENDING
    const deliveries = await db.emailDelivery.findMany({ where: { reportRunId } });
    const pending = deliveries.some((d) => d.status === "PENDING");
    if (!pending && deliveries.length > 0) {
      const anyFailed = deliveries.some((d) => d.status === "FAILED" || d.status === "BOUNCED");
      const anyTaskFailed = run.tasks.some((t) => t.status === "FAILED");
      const anySucceeded = deliveries.some(
        (d) => d.status === "SUBMITTED" || d.status === "DELIVERED",
      );

      const finalStatus = !anySucceeded
        ? "FAILED"
        : anyFailed || anyTaskFailed
          ? "PARTIAL"
          : "SENT";
      await db.reportRun.update({
        where: { id: reportRunId },
        data: { status: finalStatus, completedAt: new Date() },
      });
    }
  }
}
