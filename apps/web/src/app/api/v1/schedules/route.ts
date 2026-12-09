import type { NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { reports } = getServices();
    const schedules = await reports.listSchedules(user.id, organizationId);
    return ok({ schedules });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = await req.json();

    const { reports } = getServices();
    const schedule = await reports.createSchedule(user.id, body);
    return ok({ schedule }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

