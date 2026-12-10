import type { NextRequest } from "next/server";
import { z } from "zod";
import { ValidationError } from "@marketingpulse/domain";
import type { ProviderType } from "@marketingpulse/shared";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const attachResourceSchema = z.object({
  organizationId: z.string().min(1),
  websiteId: z.string().min(1),
  provider: z.enum(["GA4", "GSC", "GOOGLE_ADS", "GOOGLE_BUSINESS"]),
  externalId: z.string().min(1),
  name: z.string().min(1),
  resourceType: z.string().min(1),
  metadata: z.record(z.unknown()).optional(),
});

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: connectionId } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    const provider = req.nextUrl.searchParams.get("provider") as ProviderType | null;

    if (!organizationId || !provider) {
      throw new ValidationError("organizationId and provider query parameters are required");
    }

    const { integrations } = getServices();
    const resources = await integrations.discoverResources(
      user.id,
      organizationId,
      connectionId,
      provider,
    );
    return ok({ resources });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: oauthConnectionId } = await context.params;
    const body = attachResourceSchema.parse(await req.json());

    const { integrations } = getServices();
    const result = await integrations.attachResource(user.id, body.organizationId, {
      websiteId: body.websiteId,
      oauthConnectionId,
      provider: body.provider,
      externalId: body.externalId,
      name: body.name,
      resourceType: body.resourceType,
      metadata: body.metadata,
    });
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: integrationId } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    const resourceId = req.nextUrl.searchParams.get("resourceId");

    if (!organizationId || !resourceId) {
      throw new ValidationError("organizationId and resourceId query parameters are required");
    }

    const { integrations } = getServices();
    await integrations.detachResource(user.id, organizationId, integrationId, resourceId);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
