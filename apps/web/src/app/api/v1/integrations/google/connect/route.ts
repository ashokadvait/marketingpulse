import { NextResponse, type NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import type { ProviderType } from "@marketingpulse/shared";
import { handleApiError, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

const VALID_PROVIDERS: ProviderType[] = ["GA4", "GSC", "GOOGLE_ADS", "GOOGLE_BUSINESS"];

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const rawProviders = req.nextUrl.searchParams.get("providers");
    const providers = rawProviders
      ? (rawProviders
          .split(",")
          .filter((p): p is ProviderType =>
            VALID_PROVIDERS.includes(p as ProviderType),
          ) as ProviderType[])
      : VALID_PROVIDERS;

    const { integrations } = getServices();
    const { authorizationUrl } = await integrations.startGoogleOAuth(
      user.id,
      organizationId,
      providers.length > 0 ? providers : VALID_PROVIDERS,
    );

    return NextResponse.redirect(authorizationUrl);
  } catch (err) {
    return handleApiError(err);
  }
}
