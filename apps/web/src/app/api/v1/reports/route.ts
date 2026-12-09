import type { NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { enqueueReportRun, getServices } from "@/lib/services";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    const websiteId = req.nextUrl.searchParams.get("websiteId") ?? undefined;
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { reports } = getServices();
    const runs = await reports.listReportRuns(user.id, organizationId, websiteId);
    return ok({ reports: runs });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = await req.json();

    const { reports } = getServices();
    const run = await reports.createReportRun(user.id, body);
    await enqueueReportRun(run.id);

    return ok({ reportRunId: run.id, status: run.status }, 202);
  } catch (err) {
    return handleApiError(err);
  }
}

