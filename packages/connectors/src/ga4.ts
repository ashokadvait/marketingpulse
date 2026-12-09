import type { DateRange, NormalizedMetric } from "@marketingpulse/shared";
import { fetchJsonWithRetry } from "./http";
import type {
  ConnectorAuthContext,
  DiscoveredResource,
  FetchMetricsOptions,
  MarketingConnector,
} from "./types";

type Ga4AccountSummariesResponse = {
  accountSummaries?: Array<{
    displayName?: string;
    propertySummaries?: Array<{
      property: string;
      displayName: string;
    }>;
  }>;
};

type Ga4RunReportResponse = {
  rows?: Array<{
    dimensionValues?: Array<{ value: string }>;
    metricValues?: Array<{ value: string }>;
  }>;
};

function formatGa4Date(yyyymmdd: string): string {
  if (yyyymmdd.length !== 8) return yyyymmdd;
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

export class Ga4Connector implements MarketingConnector {
  readonly provider = "GA4" as const;

  async listResources(auth: ConnectorAuthContext): Promise<DiscoveredResource[]> {
    const data = await fetchJsonWithRetry<Ga4AccountSummariesResponse>(
      "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200",
      {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
      },
      { provider: "GA4" },
    );

    const resources: DiscoveredResource[] = [];
    for (const account of data.accountSummaries ?? []) {
      for (const prop of account.propertySummaries ?? []) {
        resources.push({
          externalId: prop.property, // e.g. properties/123456789
          name: `${prop.displayName}${account.displayName ? ` (${account.displayName})` : ""}`,
          resourceType: "GA4_PROPERTY",
          metadata: { accountName: account.displayName },
        });
      }
    }
    return resources;
  }

  async testConnection(auth: ConnectorAuthContext, resourceId: string): Promise<void> {
    await this.runReport(auth.accessToken, resourceId, {
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      metrics: [{ name: "sessions" }],
      limit: 1,
    });
  }

  async fetchMetrics(
    auth: ConnectorAuthContext,
    resourceId: string,
    range: DateRange,
    _options?: FetchMetricsOptions,
  ): Promise<NormalizedMetric[]> {
    const fetchedAt = new Date().toISOString();
    const metrics: NormalizedMetric[] = [];

    // 1. Daily overview (sessions, users, engagedSessions, keyEvents)
    const dailyReport = await this.runReport(auth.accessToken, resourceId, {
      dateRanges: [{ startDate: range.startDate, endDate: range.endDate }],
      dimensions: [{ name: "date" }],
      metrics: [
        { name: "sessions" },
        { name: "totalUsers" },
        { name: "newUsers" },
        { name: "engagedSessions" },
        { name: "keyEvents" },
        { name: "eventCount" },
      ],
      limit: 10000,
    });

    const dailyMetricDefs = [
      { key: "ga4_sessions", unit: "count" as const },
      { key: "ga4_total_users", unit: "count" as const },
      { key: "ga4_new_users", unit: "count" as const },
      { key: "ga4_engaged_sessions", unit: "count" as const },
      { key: "ga4_key_events", unit: "count" as const },
      { key: "ga4_event_count", unit: "count" as const },
    ];

    for (const row of dailyReport.rows ?? []) {
      const rawDate = row.dimensionValues?.[0]?.value;
      const obsDate = rawDate ? formatGa4Date(rawDate) : undefined;
      for (let i = 0; i < dailyMetricDefs.length; i++) {
        const def = dailyMetricDefs[i]!;
        const val = row.metricValues?.[i]?.value;
        if (val !== undefined) {
          metrics.push({
            provider: "GA4",
            resourceId,
            metricKey: def.key,
            value: val,
            unit: def.unit,
            observationDate: obsDate,
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          });
        }
      }
    }

    // 2. Traffic channels breakdown
    const channelReport = await this.runReport(auth.accessToken, resourceId, {
      dateRanges: [{ startDate: range.startDate, endDate: range.endDate }],
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }],
      limit: 25,
    });

    for (const row of channelReport.rows ?? []) {
      const channel = row.dimensionValues?.[0]?.value ?? "Unassigned";
      const sessions = row.metricValues?.[0]?.value;
      const keyEvents = row.metricValues?.[2]?.value;
      if (sessions !== undefined) {
        metrics.push({
          provider: "GA4",
          resourceId,
          metricKey: "ga4_channel_sessions",
          value: sessions,
          unit: "count",
          dimensions: { channel },
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        });
      }
      if (keyEvents !== undefined) {
        metrics.push({
          provider: "GA4",
          resourceId,
          metricKey: "ga4_channel_key_events",
          value: keyEvents,
          unit: "count",
          dimensions: { channel },
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        });
      }
    }

    // 3. Top landing pages
    const landingReport = await this.runReport(auth.accessToken, resourceId, {
      dateRanges: [{ startDate: range.startDate, endDate: range.endDate }],
      dimensions: [{ name: "landingPagePlusQueryString" }],
      metrics: [{ name: "sessions" }, { name: "engagedSessions" }, { name: "keyEvents" }],
      limit: 15,
    });

    for (const row of landingReport.rows ?? []) {
      const page = row.dimensionValues?.[0]?.value ?? "/";
      const sessions = row.metricValues?.[0]?.value;
      if (sessions !== undefined) {
        metrics.push({
          provider: "GA4",
          resourceId,
          metricKey: "ga4_landing_page_sessions",
          value: sessions,
          unit: "count",
          dimensions: { page },
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        });
      }
    }

    return metrics;
  }

  private async runReport(
    accessToken: string,
    propertyId: string,
    body: Record<string, unknown>,
  ): Promise<Ga4RunReportResponse> {
    const normalizedId = propertyId.startsWith("properties/")
      ? propertyId
      : `properties/${propertyId}`;
    return fetchJsonWithRetry<Ga4RunReportResponse>(
      `https://analyticsdata.googleapis.com/v1beta/${normalizedId}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      { provider: "GA4" },
    );
  }
}

