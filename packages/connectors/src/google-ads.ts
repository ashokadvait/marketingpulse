import type { DateRange, NormalizedMetric } from "@marketingpulse/shared";
import { fetchJsonWithRetry } from "./http";
import {
  ConnectorError,
  type ConnectorAuthContext,
  type DiscoveredResource,
  type MarketingConnector,
} from "./types";

const GOOGLE_ADS_API_VERSION = "v23";

type AccessibleCustomersResponse = {
  resourceNames?: string[];
};

type SearchStreamBatch = {
  results?: Array<{
    customer?: {
      id?: string;
      currencyCode?: string;
      descriptiveName?: string;
      manager?: boolean;
    };
    customerClient?: {
      id?: string;
      descriptiveName?: string;
      currencyCode?: string;
      manager?: boolean;
      status?: string;
    };
    campaign?: { id?: string; name?: string };
    segments?: { date?: string };
    metrics?: {
      impressions?: string;
      clicks?: string;
      costMicros?: string;
      conversions?: number;
      conversionsValue?: number;
    };
  }>;
};

function sanitizeCustomerId(id: string): string {
  return id.replace(/^customers\//, "").replace(/-/g, "");
}

function buildAdsHeaders(auth: ConnectorAuthContext): Record<string, string> {
  if (!auth.googleAdsDeveloperToken) {
    throw new ConnectorError({
      provider: "GOOGLE_ADS",
      message: "Google Ads Developer Token is not configured in Platform Settings",
      retryable: false,
    });
  }
  return {
    Authorization: `Bearer ${auth.accessToken}`,
    "developer-token": auth.googleAdsDeveloperToken,
    "Content-Type": "application/json",
    ...(auth.googleAdsLoginCustomerId
      ? { "login-customer-id": sanitizeCustomerId(auth.googleAdsLoginCustomerId) }
      : {}),
  };
}

export class GoogleAdsConnector implements MarketingConnector {
  readonly provider = "GOOGLE_ADS" as const;

  async listResources(auth: ConnectorAuthContext): Promise<DiscoveredResource[]> {
    const data = await fetchJsonWithRetry<AccessibleCustomersResponse>(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers:listAccessibleCustomers`,
      {
        headers: buildAdsHeaders(auth),
      },
      { provider: "GOOGLE_ADS" },
    );

    const accessibleIds = (data.resourceNames ?? []).map(sanitizeCustomerId);
    const byId = new Map<string, DiscoveredResource>();

    await Promise.allSettled(
      accessibleIds.map(async (id) => {
        try {
          const batches = await fetchJsonWithRetry<SearchStreamBatch[]>(
            `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${id}/googleAds:searchStream`,
            {
              method: "POST",
              headers: buildAdsHeaders({ ...auth, googleAdsLoginCustomerId: id }),
              body: JSON.stringify({
                query:
                  "SELECT customer.id, customer.descriptive_name, customer.manager, customer.currency_code FROM customer LIMIT 1",
              }),
            },
            { provider: "GOOGLE_ADS", maxAttempts: 1 },
          );

          const customer = batches?.[0]?.results?.[0]?.customer;
          const descriptiveName = customer?.descriptiveName?.trim();
          const currencyCode = customer?.currencyCode;
          const isManager = Boolean(customer?.manager);

          byId.set(id, {
            externalId: id,
            name: descriptiveName
              ? `${descriptiveName}${isManager ? " [Manager]" : ""}${currencyCode ? ` (${currencyCode})` : ""}`
              : `Google Ads Customer ${id}`,
            resourceType: isManager ? "GOOGLE_ADS_MANAGER" : "GOOGLE_ADS_CUSTOMER",
            metadata: {
              resourceName: `customers/${id}`,
              descriptiveName,
              currencyCode,
              isManager,
            },
          });

          // If this is a Manager (MCC) account, also discover its enabled client accounts
          if (isManager) {
            const clientBatches = await fetchJsonWithRetry<SearchStreamBatch[]>(
              `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${id}/googleAds:searchStream`,
              {
                method: "POST",
                headers: buildAdsHeaders({ ...auth, googleAdsLoginCustomerId: id }),
                body: JSON.stringify({
                  query:
                    "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.status = 'ENABLED' AND customer_client.manager = FALSE",
                }),
              },
              { provider: "GOOGLE_ADS", maxAttempts: 1 },
            );

            for (const batch of clientBatches ?? []) {
              for (const row of batch.results ?? []) {
                const cc = row.customerClient;
                if (!cc?.id) continue;
                const clientId = sanitizeCustomerId(cc.id);
                if (byId.has(clientId)) continue;
                const ccName = cc.descriptiveName?.trim();
                byId.set(clientId, {
                  externalId: clientId,
                  name: ccName
                    ? `${ccName}${cc.currencyCode ? ` (${cc.currencyCode})` : ""}`
                    : `Google Ads Customer ${clientId}`,
                  resourceType: "GOOGLE_ADS_CUSTOMER",
                  metadata: {
                    resourceName: `customers/${clientId}`,
                    descriptiveName: ccName,
                    currencyCode: cc.currencyCode,
                    loginCustomerId: id,
                  },
                });
              }
            }
          }
        } catch {
          // Fallback to ID if customer details cannot be queried directly
          if (!byId.has(id)) {
            byId.set(id, {
              externalId: id,
              name: `Google Ads Customer ${id}`,
              resourceType: "GOOGLE_ADS_CUSTOMER",
              metadata: { resourceName: `customers/${id}` },
            });
          }
        }
      }),
    );

    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async testConnection(auth: ConnectorAuthContext, resourceId: string): Promise<void> {
    const customerId = sanitizeCustomerId(resourceId);
    await fetchJsonWithRetry<SearchStreamBatch[]>(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${customerId}/googleAds:searchStream`,
      {
        method: "POST",
        headers: buildAdsHeaders(auth),
        body: JSON.stringify({
          query: "SELECT customer.id, customer.currency_code FROM customer LIMIT 1",
        }),
      },
      { provider: "GOOGLE_ADS" },
    );
  }

  async fetchMetrics(
    auth: ConnectorAuthContext,
    resourceId: string,
    range: DateRange,
  ): Promise<NormalizedMetric[]> {
    const customerId = sanitizeCustomerId(resourceId);
    const fetchedAt = new Date().toISOString();
    const query = `
      SELECT
        customer.currency_code,
        campaign.id,
        campaign.name,
        segments.date,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions,
        metrics.conversions_value
      FROM campaign
      WHERE segments.date BETWEEN '${range.startDate}' AND '${range.endDate}'
        AND campaign.status != 'REMOVED'
    `;

    const batches = await fetchJsonWithRetry<SearchStreamBatch[]>(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${customerId}/googleAds:searchStream`,
      {
        method: "POST",
        headers: buildAdsHeaders(auth),
        body: JSON.stringify({ query }),
      },
      { provider: "GOOGLE_ADS" },
    );

    const metrics: NormalizedMetric[] = [];
    for (const batch of batches ?? []) {
      for (const row of batch.results ?? []) {
        const currency = row.customer?.currencyCode ?? "INR";
        const date = row.segments?.date;
        const campaignName = row.campaign?.name ?? "Campaign";
        const campaignId = row.campaign?.id ?? "";
        const m = row.metrics;
        if (!m) continue;

        const cost = m.costMicros ? (Number(m.costMicros) / 1_000_000).toFixed(6) : "0";
        const dims = { campaignId, campaignName };

        metrics.push(
          {
            provider: "GOOGLE_ADS",
            resourceId: customerId,
            metricKey: "ads_cost",
            value: cost,
            unit: "currency",
            currency,
            dimensions: dims,
            observationDate: date,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          },
          {
            provider: "GOOGLE_ADS",
            resourceId: customerId,
            metricKey: "ads_clicks",
            value: m.clicks ?? "0",
            unit: "count",
            dimensions: dims,
            observationDate: date,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          },
          {
            provider: "GOOGLE_ADS",
            resourceId: customerId,
            metricKey: "ads_impressions",
            value: m.impressions ?? "0",
            unit: "count",
            dimensions: dims,
            observationDate: date,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          },
          {
            provider: "GOOGLE_ADS",
            resourceId: customerId,
            metricKey: "ads_conversions",
            value: String(m.conversions ?? 0),
            unit: "count",
            dimensions: dims,
            observationDate: date,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          },
          {
            provider: "GOOGLE_ADS",
            resourceId: customerId,
            metricKey: "ads_conversions_value",
            value: String(m.conversionsValue ?? 0),
            unit: "currency",
            currency,
            dimensions: dims,
            observationDate: date,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          },
        );
      }
    }

    return metrics;
  }
}

