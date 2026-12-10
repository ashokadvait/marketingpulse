import { createHash, randomBytes } from "node:crypto";
import type { ProviderType } from "@marketingpulse/shared";
import { fetchJsonWithRetry } from "./http";
import { ConnectorError } from "./types";

export const GOOGLE_OAUTH_SCOPES: Record<ProviderType, string> = {
  GA4: "https://www.googleapis.com/auth/analytics.readonly",
  GSC: "https://www.googleapis.com/auth/webmasters.readonly",
  GOOGLE_ADS: "https://www.googleapis.com/auth/adwords",
  GOOGLE_BUSINESS: "https://www.googleapis.com/auth/business.manage",
};

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

export const BASE_GOOGLE_IDENTITY_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
];

export const ALL_GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  GOOGLE_OAUTH_SCOPES.GA4,
  GOOGLE_OAUTH_SCOPES.GSC,
  GOOGLE_OAUTH_SCOPES.GOOGLE_ADS,
  GOOGLE_OAUTH_SCOPES.GOOGLE_BUSINESS,
  GMAIL_SEND_SCOPE,
];

export function buildScopesForProviders(
  providers: ProviderType[],
  options: { includeGmailSend?: boolean } = { includeGmailSend: true },
): string[] {
  const unique = new Set<string>(BASE_GOOGLE_IDENTITY_SCOPES);
  for (const p of providers) {
    unique.add(GOOGLE_OAUTH_SCOPES[p]);
  }
  if (options.includeGmailSend !== false) {
    unique.add(GMAIL_SEND_SCOPE);
  }
  return [...unique];
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function generateOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export function buildGoogleAuthorizationUrl(params: {
  config: GoogleOAuthConfig;
  state: string;
  codeChallenge: string;
  scopes: string[];
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", params.config.clientId);
  url.searchParams.set("redirect_uri", params.config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", params.scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export type GoogleTokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
};

export async function exchangeGoogleAuthCode(params: {
  config: GoogleOAuthConfig;
  code: string;
  codeVerifier: string;
}): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    client_id: params.config.clientId,
    client_secret: params.config.clientSecret,
    redirect_uri: params.config.redirectUri,
    grant_type: "authorization_code",
    code: params.code,
    code_verifier: params.codeVerifier,
  });

  return fetchJsonWithRetry<GoogleTokenResponse>(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    },
    { provider: "GOOGLE_OAUTH", maxAttempts: 2 },
  );
}

export async function refreshGoogleAccessToken(params: {
  config: GoogleOAuthConfig;
  refreshToken: string;
}): Promise<{ accessToken: string; expiresAt: Date; grantedScopes?: string[] }> {
  const body = new URLSearchParams({
    client_id: params.config.clientId,
    client_secret: params.config.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: "refresh_token",
  });

  const data = await fetchJsonWithRetry<GoogleTokenResponse>(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    },
    { provider: "GOOGLE_OAUTH", maxAttempts: 2 },
  );

  if (!data.access_token) {
    throw new ConnectorError({
      provider: "GOOGLE_OAUTH",
      message: "Google token refresh returned no access_token",
      reauthRequired: true,
    });
  }

  return {
    accessToken: data.access_token,
    expiresAt: new Date(Date.now() + Math.max(data.expires_in - 60, 60) * 1000),
    grantedScopes: data.scope ? data.scope.split(" ").filter(Boolean) : undefined,
  };
}

export async function fetchGoogleAccountEmail(accessToken: string): Promise<string | null> {
  try {
    const info = await fetchJsonWithRetry<{ email?: string }>(
      "https://www.googleapis.com/oauth2/v2/userinfo",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      { provider: "GOOGLE_OAUTH", maxAttempts: 2 },
    );
    return info.email ?? null;
  } catch {
    return null;
  }
}
