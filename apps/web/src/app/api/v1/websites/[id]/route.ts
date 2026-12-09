import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { ValidationError, WebsiteService } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";

const websiteService = new WebsiteService(prisma);

type RouteContext = {
  params: Promise<{ id: string }>;
};

function requireOrganizationIdParam(req: NextRequest): string {
  const organizationId =
    req.nextUrl.searchParams.get("organizationId") ?? req.headers.get("x-organization-id");
  if (!organizationId) {
    throw new ValidationError(
      "organizationId query parameter or x-organization-id header required",
    );
  }
  return organizationId;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = requireOrganizationIdParam(req);
    const website = await websiteService.getById(user.id, organizationId, id);
    return ok({ website });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = requireOrganizationIdParam(req);
    const body = await req.json();
    const website = await websiteService.update(user.id, organizationId, id, body);
    return ok({ website });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = requireOrganizationIdParam(req);
    await websiteService.delete(user.id, organizationId, id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
