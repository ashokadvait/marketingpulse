import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { NotFoundError, requireOrganizationMember, ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { enqueueReportRun, getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: scheduleId } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    await requireOrganizationMember(prisma, user.id, organizationId, "schedules:manage");

    const schedule = await prisma.reportSchedule.findFirst({
      where: { id: scheduleId, website: { organizationId } },
    });
    if (!schedule) throw new NotFoundError("Schedule not found");

    const { reports } = getServices();
    const run = await reports.createReportRun(user.id, {
      organizationId,
      websiteId: schedule.websiteId,
      templateId: schedule.templateId,
      deliveryMode: "MANUAL_SEND",
    });

    await enqueueReportRun(run.id, schedule.recipients);

    return ok({ reportRunId: run.id, status: run.status }, 202);
  } catch (err) {
    return handleApiError(err);
  }
}

