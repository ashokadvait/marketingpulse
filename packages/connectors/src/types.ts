import type { DateRange, NormalizedMetric, ProviderType } from "@marketingpulse/shared";

export type DiscoveredResource = {
  externalId: string;
  name: string;
  resourceType: string;
  metadata?: Record<string, unknown>;
};

export type ConnectorAuthContext = {
  accessToken: string;
  /** Required only for Google Ads API */
  googleAdsDeveloperToken?: string;
  /** Optional MCC login-customer-id for Google Ads API */
  googleAdsLoginCustomerId?: string;
};

export type FetchMetricsOptions = {
  /** Optional provider-specific settings (e.g. GA4 conversion event names) */
  settings?: Record<string, unknown>;
};

export class ConnectorError extends Error {
  readonly provider: ProviderType | "GOOGLE_OAUTH";
  readonly statusCode?: number;
  readonly retryable: boolean;
  readonly reauthRequired: boolean;

  constructor(options: {
    provider: ProviderType | "GOOGLE_OAUTH";
    message: string;
    statusCode?: number;
    retryable?: boolean;
    reauthRequired?: boolean;
  }) {
    super(options.message);
    this.name = "ConnectorError";
    this.provider = options.provider;
    this.statusCode = options.statusCode;
    this.retryable = options.retryable ?? false;
    this.reauthRequired = options.reauthRequired ?? false;
  }
}

export interface MarketingConnector {
  readonly provider: ProviderType;
  listResources(auth: ConnectorAuthContext): Promise<DiscoveredResource[]>;
  testConnection(auth: ConnectorAuthContext, resourceId: string): Promise<void>;
  fetchMetrics(
    auth: ConnectorAuthContext,
    resourceId: string,
    range: DateRange,
    options?: FetchMetricsOptions,
  ): Promise<NormalizedMetric[]>;
}

