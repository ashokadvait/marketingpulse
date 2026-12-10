import type { NextRequest } from "next/server";
import { z } from "zod";
import { getServerEnv } from "@marketingpulse/config";
import { prisma } from "@marketingpulse/database";
import { NotFoundError, requireOrganizationMember, ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { enqueueEmailDeliveries, getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const sendReportSchema = z.object({
  organizationId: z.string().min(1),
  recipients: z.array(z.string().email()).min(1),
});

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: reportRunId } = await context.params;
    const body = sendReportSchema.parse(await req.json());

    await requireOrganizationMember(prisma, user.id, body.organizationId, "reports:send");

    const env = getServerEnv();
    if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) {
      throw new ValidationError(
        "RESEND_API_KEY is not configured. Add RESEND_API_KEY to .env (or switch EMAIL_PROVIDER=gmail).",
      );
    }

    if (env.EMAIL_PROVIDER === "gmail") {
      // Validate up front that the org's connected Google account has gmail.send scope & valid token
      const { integrations } = getServices();
      await integrations.getGmailSendContext(body.organizationId);
    }

    const run = await prisma.reportRun.findFirst({
      where: { id: reportRunId, website: { organizationId: body.organizationId } },
      include: { report: true },
    });
    if (!run?.report) {
      throw new NotFoundError("Generated report not found");
    }

    await prisma.reportRun.update({
      where: { id: run.id },
      data: { status: "SENDING" },
    });

    await enqueueEmailDeliveries(run.id, body.recipients);

    return ok({ reportRunId: run.id, queuedRecipients: body.recipients.length }, 202);
  } catch (err) {
    return handleApiError(err);
  }
}
