import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { ValidationError, WebsiteService } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";

const websiteService = new WebsiteService(prisma);

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }
    const websites = await websiteService.list(user.id, organizationId);
    return ok({ websites });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = await req.json();
    const website = await websiteService.create(user.id, body);
    return ok({ website }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
