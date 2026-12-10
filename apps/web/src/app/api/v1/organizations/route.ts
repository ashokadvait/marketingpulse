import type { NextRequest } from "next/server";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

export async function GET() {
  try {
    const user = await requireAuthUser();
    const { organizations: orgService } = getServices();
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
    const { organizations: orgService, integrations } = getServices();
    const organization = await orgService.create(user.id, body);
    await integrations.syncFromUserGoogleAccount(user.id, [organization.id]);
    return ok({ organization }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
