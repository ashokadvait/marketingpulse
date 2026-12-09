import type { NextRequest } from "next/server";
import { z } from "zod";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const patchScheduleSchema = z.object({
  organizationId: z.string().min(1),
  enabled: z.boolean().optional(),
  recipients: z.array(z.string().email()).min(1).optional(),
  name: z.string().trim().min(2).max(120).optional(),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = patchScheduleSchema.parse(await req.json());

    const { reports } = getServices();
    const schedule = await reports.updateSchedule(user.id, body.organizationId, id, {
      enabled: body.enabled,
      recipients: body.recipients,
      name: body.name,
    });
    return ok({ schedule });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { reports } = getServices();
    await reports.deleteSchedule(user.id, organizationId, id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}

