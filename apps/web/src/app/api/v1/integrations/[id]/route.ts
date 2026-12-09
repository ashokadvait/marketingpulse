import type { NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { integrations } = getServices();
    await integrations.deleteIntegration(user.id, organizationId, id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}

