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

    const { integrations } = getServices();
    const data = await integrations.listOrganizationIntegrations(user.id, organizationId);
    return ok(data);
  } catch (err) {
    return handleApiError(err);
  }
}

