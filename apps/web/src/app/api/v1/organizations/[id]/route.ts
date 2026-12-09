import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { OrganizationService } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";

const orgService = new OrganizationService(prisma);

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organization = await orgService.getById(user.id, id);
    return ok({ organization });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = await req.json();
    const organization = await orgService.update(user.id, id, body);
    return ok({ organization });
  } catch (err) {
    return handleApiError(err);
  }
}
