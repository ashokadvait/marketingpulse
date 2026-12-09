import { NextResponse, type NextRequest } from "next/server";
import { ValidationError } from "@marketingpulse/domain";
import { handleApiError } from "@/lib/api";
import { getServices } from "@/lib/services";

export async function GET(req: NextRequest) {
  try {
    const code = req.nextUrl.searchParams.get("code");
    const state = req.nextUrl.searchParams.get("state");
    const oauthError = req.nextUrl.searchParams.get("error");

    const { integrations, env } = getServices();
    const baseUrl = env.APP_URL.replace(/\/$/, "");

    if (oauthError) {
      return NextResponse.redirect(
        `${baseUrl}/dashboard?tab=integrations&error=${encodeURIComponent(oauthError)}`,
      );
    }

    if (!code || !state) {
      throw new ValidationError("Missing OAuth code or state parameter");
    }

    const result = await integrations.handleGoogleOAuthCallback({ state, code });
    return NextResponse.redirect(
      `${baseUrl}/dashboard?tab=integrations&connected=1&account=${encodeURIComponent(result.accountEmail ?? "")}`,
    );
  } catch (err) {
    return handleApiError(err);
  }
}

