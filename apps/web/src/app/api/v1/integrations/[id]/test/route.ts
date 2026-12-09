import type { NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { integrations } = getServices();
    const result = await integrations.testIntegration(user.id, organizationId, id);
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

