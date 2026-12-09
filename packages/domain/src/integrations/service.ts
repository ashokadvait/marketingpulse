import type { SecretCipher } from "@marketingpulse/config";
import {
  buildGoogleAuthorizationUrl,
  buildScopesForProviders,
  ConnectorError,
  exchangeGoogleAuthCode,
  fetchGoogleAccountEmail,
  generateOAuthState,
  generatePkcePair,
  getConnector,
  refreshGoogleAccessToken,
  type ConnectorAuthContext,
  type GoogleOAuthConfig,
} from "@marketingpulse/connectors";
import type { Prisma, PrismaClient, Provider } from "@marketingpulse/database";
import type { ProviderType } from "@marketingpulse/shared";
import { recordAuditLog } from "../audit/service";
import { requireOrganizationMember } from "../auth/rbac";
import { NotFoundError, ValidationError } from "../errors";
import { PLATFORM_SETTING_KEYS, PlatformSettingService } from "../settings/service";

export class IntegrationService {
  private readonly settings: PlatformSettingService;

  constructor(
    private readonly db: PrismaClient,
    private readonly cipher: SecretCipher,
    private readonly appUrl: string,
  ) {
    this.settings = new PlatformSettingService(db, cipher);
  }

  async resolveGoogleOAuthConfig(): Promise<GoogleOAuthConfig> {
    const clientId =
      (await this.settings.getSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_ID)) ??
      process.env.GOOGLE_CLIENT_ID;
    const clientSecret =
      (await this.settings.getSecret(PLATFORM_SETTING_KEYS.GOOGLE_OAUTH_CLIENT_SECRET)) ??
      process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new ValidationError(
        "Google OAuth Client ID and Client Secret are not configured. Set them in Platform Settings.",
      );
    }

    return {
      clientId,
      clientSecret,
      redirectUri: `${this.appUrl.replace(/\/$/, "")}/api/v1/integrations/google/callback`,
    };
  }

  async resolveGoogleAdsDeveloperToken(): Promise<string | undefined> {
    return (
      (await this.settings.getSecret(PLATFORM_SETTING_KEYS.GOOGLE_ADS_DEVELOPER_TOKEN)) ??
      process.env.GOOGLE_ADS_DEVELOPER_TOKEN ??
      undefined
    );
  }

  async startGoogleOAuth(
    userId: string,
    organizationId: string,
    providers: ProviderType[] = ["GA4", "GSC", "GOOGLE_ADS", "GOOGLE_BUSINESS"],
  ): Promise<{ authorizationUrl: string; state: string }> {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:manage");

    const config = await this.resolveGoogleOAuthConfig();
    const state = generateOAuthState();
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const scopes = buildScopesForProviders(providers);

    await this.db.oAuthState.create({
      data: {
        state,
        codeVerifier,
        organizationId,
        userId,
        scopes,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const authorizationUrl = buildGoogleAuthorizationUrl({
      config,
      state,
      codeChallenge,
      scopes,
    });

    return { authorizationUrl, state };
  }

  async handleGoogleOAuthCallback(params: { state: string; code: string }) {
    const oauthState = await this.db.oAuthState.findUnique({
      where: { state: params.state },
    });

    if (!oauthState || oauthState.expiresAt < new Date()) {
      throw new ValidationError("Invalid or expired OAuth state");
    }

    // Consume state (one-time use)
    await this.db.oAuthState.delete({ where: { id: oauthState.id } });

    // Re-verify initiating user still has permission
    await requireOrganizationMember(
      this.db,
      oauthState.userId,
      oauthState.organizationId,
      "integrations:manage",
    );

    const config = await this.resolveGoogleOAuthConfig();
    const tokens = await exchangeGoogleAuthCode({
      config,
      code: params.code,
      codeVerifier: oauthState.codeVerifier,
    });

    if (!tokens.refresh_token) {
      throw new ValidationError(
        "Google did not return a refresh token. Please revoke previous access or re-consent.",
      );
    }

    const accountEmail = await fetchGoogleAccountEmail(tokens.access_token);
    const grantedScopes = tokens.scope
      ? tokens.scope.split(" ").filter(Boolean)
      : oauthState.scopes;

    const existing = accountEmail
      ? await this.db.oAuthConnection.findFirst({
          where: {
            organizationId: oauthState.organizationId,
            provider: "GOOGLE",
            accountEmail,
          },
        })
      : null;

    const encryptedRefreshToken = this.cipher.encrypt(tokens.refresh_token);
    const encryptedAccessToken = this.cipher.encrypt(tokens.access_token);
    const accessTokenExpiresAt = new Date(Date.now() + Math.max(tokens.expires_in - 60, 60) * 1000);

    const connection = existing
      ? await this.db.oAuthConnection.update({
          where: { id: existing.id },
          data: {
            encryptedRefreshToken,
            encryptedAccessToken,
            accessTokenExpiresAt,
            grantedScopes,
            status: "CONNECTED",
            lastRefreshedAt: new Date(),
            lastError: null,
          },
        })
      : await this.db.oAuthConnection.create({
          data: {
            organizationId: oauthState.organizationId,
            provider: "GOOGLE",
            accountEmail,
            encryptedRefreshToken,
            encryptedAccessToken,
            accessTokenExpiresAt,
            grantedScopes,
            status: "CONNECTED",
            lastRefreshedAt: new Date(),
          },
        });

    await recordAuditLog(this.db, {
      organizationId: oauthState.organizationId,
      actorUserId: oauthState.userId,
      action: "integration.google_connected",
      entityType: "OAuthConnection",
      entityId: connection.id,
      metadata: { accountEmail, scopeCount: grantedScopes.length },
    });

    return {
      connectionId: connection.id,
      organizationId: oauthState.organizationId,
      accountEmail,
    };
  }

  /**
   * Returns a valid access token for an OAuthConnection, refreshing automatically if expired.
   * Marks the connection REAUTH_REQUIRED on invalid_grant.
   */
  async getConnectorAuthContext(connectionId: string): Promise<ConnectorAuthContext> {
    const connection = await this.db.oAuthConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection) {
      throw new NotFoundError("OAuth connection not found");
    }

    const googleAdsDeveloperToken = await this.resolveGoogleAdsDeveloperToken();

    if (
      connection.encryptedAccessToken &&
      connection.accessTokenExpiresAt &&
      connection.accessTokenExpiresAt > new Date(Date.now() + 30_000)
    ) {
      return {
        accessToken: this.cipher.decrypt(connection.encryptedAccessToken),
        googleAdsDeveloperToken,
      };
    }

    const config = await this.resolveGoogleOAuthConfig();
    const refreshToken = this.cipher.decrypt(connection.encryptedRefreshToken);

    try {
      const refreshed = await refreshGoogleAccessToken({ config, refreshToken });
      await this.db.oAuthConnection.update({
        where: { id: connection.id },
        data: {
          encryptedAccessToken: this.cipher.encrypt(refreshed.accessToken),
          accessTokenExpiresAt: refreshed.expiresAt,
          lastRefreshedAt: new Date(),
          status: "CONNECTED",
          lastError: null,
        },
      });
      return {
        accessToken: refreshed.accessToken,
        googleAdsDeveloperToken,
      };
    } catch (err) {
      if (err instanceof ConnectorError && err.reauthRequired) {
        await this.db.oAuthConnection.update({
          where: { id: connection.id },
          data: {
            status: "REAUTH_REQUIRED",
            lastError: err.message,
          },
        });
      }
      throw err;
    }
  }

  async listOrganizationIntegrations(userId: string, organizationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:read");

    const [connections, integrations] = await Promise.all([
      this.db.oAuthConnection.findMany({
        where: { organizationId },
        select: {
          id: true,
          provider: true,
          accountEmail: true,
          grantedScopes: true,
          status: true,
          connectedAt: true,
          lastRefreshedAt: true,
          lastError: true,
        },
        orderBy: { connectedAt: "desc" },
      }),
      this.db.integration.findMany({
        where: { website: { organizationId } },
        include: {
          website: { select: { id: true, name: true, domain: true } },
          resources: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return { connections, integrations };
  }

  async discoverResources(
    userId: string,
    organizationId: string,
    connectionId: string,
    provider: ProviderType,
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:read");

    const connection = await this.db.oAuthConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!connection) {
      throw new NotFoundError("OAuth connection not found");
    }

    const authContext = await this.getConnectorAuthContext(connection.id);
    const connector = getConnector(provider);
    return connector.listResources(authContext);
  }

  async attachResource(
    userId: string,
    organizationId: string,
    params: {
      websiteId: string;
      oauthConnectionId: string;
      provider: Provider;
      externalId: string;
      name: string;
      resourceType: string;
      metadata?: Record<string, unknown>;
    },
  ) {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:manage");

    const [website, connection] = await Promise.all([
      this.db.website.findFirst({ where: { id: params.websiteId, organizationId } }),
      this.db.oAuthConnection.findFirst({
        where: { id: params.oauthConnectionId, organizationId },
      }),
    ]);

    if (!website) throw new NotFoundError("Website not found");
    if (!connection) throw new NotFoundError("OAuth connection not found");

    let integration = await this.db.integration.findFirst({
      where: {
        websiteId: website.id,
        oauthConnectionId: connection.id,
        provider: params.provider,
      },
    });

    if (!integration) {
      integration = await this.db.integration.create({
        data: {
          websiteId: website.id,
          oauthConnectionId: connection.id,
          provider: params.provider,
          status: "CONNECTED",
        },
      });
    }

    const resource = await this.db.connectedResource.upsert({
      where: {
        integrationId_externalId: {
          integrationId: integration.id,
          externalId: params.externalId,
        },
      },
      create: {
        integrationId: integration.id,
        externalId: params.externalId,
        name: params.name,
        resourceType: params.resourceType,
        metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        selected: true,
      },
      update: {
        name: params.name,
        selected: true,
        metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "integration.resource_attached",
      entityType: "ConnectedResource",
      entityId: resource.id,
      metadata: {
        websiteId: website.id,
        provider: params.provider,
        externalId: params.externalId,
      },
    });

    return { integration, resource };
  }

  async testIntegration(userId: string, organizationId: string, integrationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:manage");

    const integration = await this.db.integration.findFirst({
      where: { id: integrationId, website: { organizationId } },
      include: { resources: { where: { selected: true } } },
    });
    if (!integration) throw new NotFoundError("Integration not found");
    const firstResource = integration.resources[0];
    if (!firstResource) {
      throw new ValidationError("No resource selected for this integration");
    }

    const authContext = await this.getConnectorAuthContext(integration.oauthConnectionId);
    const connector = getConnector(integration.provider);

    try {
      await connector.testConnection(authContext, firstResource.externalId);
      await this.db.integration.update({
        where: { id: integration.id },
        data: { status: "CONNECTED", lastError: null, lastSyncAt: new Date() },
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Connection test failed";
      await this.db.integration.update({
        where: { id: integration.id },
        data: { status: "ERROR", lastError: msg },
      });
      throw err;
    }
  }

  async deleteIntegration(userId: string, organizationId: string, integrationId: string) {
    await requireOrganizationMember(this.db, userId, organizationId, "integrations:manage");

    const integration = await this.db.integration.findFirst({
      where: { id: integrationId, website: { organizationId } },
    });
    if (!integration) throw new NotFoundError("Integration not found");

    await this.db.integration.delete({ where: { id: integration.id } });

    await recordAuditLog(this.db, {
      organizationId,
      actorUserId: userId,
      action: "integration.disconnected",
      entityType: "Integration",
      entityId: integration.id,
      metadata: { provider: integration.provider },
    });
  }
}
