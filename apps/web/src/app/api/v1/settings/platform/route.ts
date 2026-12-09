import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@marketingpulse/database";
import {
  ForbiddenError,
  PLATFORM_SETTING_KEYS,
  requireOrganizationMember,
} from "@marketingpulse/domain";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

const updatePlatformSettingsSchema = z.object({
  organizationId: z.string().min(1),
  googleClientId: z.string().trim().min(5).optional(),
  googleClientSecret: z.string().trim().min(5).optional(),
  googleAdsDeveloperToken: z.string().trim().min(5).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (organizationId) {
      await requireOrganizationMember(prisma, user.id, organizationId, "integrations:read");
    }

    const { settings, env } = getServices();
    const [hasClientId, hasClientSecret, hasAdsDevToken] = await Promise.all([
      settings.hasSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_ID),
      settings.hasSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET),
      settings.hasSecret(PLATFORM_SETTING_KEYS.GOOGLE_ADS_DEVELOPER_TOKEN),
    ]);

    return ok({
      googleOAuthConfigured:
        (hasClientId || Boolean(env.GOOGLE_CLIENT_ID)) &&
        (hasClientSecret || Boolean(env.GOOGLE_CLIENT_SECRET)),
      googleClientIdConfigured: hasClientId || Boolean(env.GOOGLE_CLIENT_ID),
      googleClientSecretConfigured: hasClientSecret || Boolean(env.GOOGLE_CLIENT_SECRET),
      googleAdsDeveloperTokenConfigured: hasAdsDevToken || Boolean(env.GOOGLE_ADS_DEVELOPER_TOKEN),
      oauthRedirectUri: `${env.APP_URL.replace(/\/$/, "")}/api/v1/integrations/google/callback`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = updatePlatformSettingsSchema.parse(await req.json());

    const membership = await requireOrganizationMember(
      prisma,
      user.id,
      body.organizationId,
      "integrations:manage",
    );
    if (membership.role !== "OWNER" && membership.role !== "ADMIN") {
      throw new ForbiddenError("Only Organization Owners or Admins can update Platform Settings");
    }

    const { settings } = getServices();

    if (body.googleClientId) {
      await settings.setSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_ID, body.googleClientId, {
        description: "Google OAuth 2.0 Client ID",
        updatedBy: user.id,
      });
    }
    if (body.googleClientSecret) {
      await settings.setSecret(
        PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET,
        body.googleClientSecret,
        {
          description: "Google OAuth 2.0 Client Secret",
          updatedBy: user.id,
        },
      );
    }
    if (body.googleAdsDeveloperToken) {
      await settings.setSecret(
        PLATFORM_SETTING_KEYS.GOOGLE_ADS_DEVELOPER_TOKEN,
        body.googleAdsDeveloperToken,
        {
          description: "Google Ads API Developer Token",
          updatedBy: user.id,
        },
      );
    }

    return ok({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}

