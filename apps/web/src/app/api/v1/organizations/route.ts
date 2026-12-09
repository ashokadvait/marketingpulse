import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { OrganizationService } from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";

const orgService = new OrganizationService(prisma);

export async function GET() {
  try {
    const user = await requireAuthUser();
    const organizations = await orgService.listForUser(user.id);
    return ok({ organizations });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = await req.json();
    const organization = await orgService.create(user.id, body);
    return ok({ organization }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
