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
    const data = await orgService.listMembers(user.id, id);
    return ok(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = await req.json();
    const result = await orgService.inviteMember(user.id, id, body);
    return ok({ invite: result.invite }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
