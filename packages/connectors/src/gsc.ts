import type { DateRange, NormalizedMetric } from "@marketingpulse/shared";
import { fetchJsonWithRetry } from "./http";
import type { ConnectorAuthContext, DiscoveredResource, MarketingConnector } from "./types";

type GscSitesResponse = {
  siteEntry?: Array<{
    siteUrl: string;
    permissionLevel: string;
  }>;
};

type GscSearchAnalyticsResponse = {
  rows?: Array<{
    keys: string[];
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  }>;
};

export class GscConnector implements MarketingConnector {
  readonly provider = "GSC" as const;

  async listResources(auth: ConnectorAuthContext): Promise<DiscoveredResource[]> {
    const data = await fetchJsonWithRetry<GscSitesResponse>(
      "https://www.googleapis.com/webmasters/v3/sites",
      {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
      },
      { provider: "GSC" },
    );

    return (data.siteEntry ?? [])
      .filter((s) => s.permissionLevel !== "siteUnverifiedUser")
      .map((site) => ({
        externalId: site.siteUrl,
        name: site.siteUrl,
        resourceType: site.siteUrl.startsWith("sc-domain:") ? "GSC_DOMAIN" : "GSC_URL_PREFIX",
        metadata: { permissionLevel: site.permissionLevel },
      }));
  }

  async testConnection(auth: ConnectorAuthContext, resourceId: string): Promise<void> {
    const today = new Date();
    const end = new Date(today.getTime() - 3 * 86400 * 1000).toISOString().slice(0, 10);
    const start = new Date(today.getTime() - 10 * 86400 * 1000).toISOString().slice(0, 10);
    await this.querySearchAnalytics(auth.accessToken, resourceId, {
      startDate: start,
      endDate: end,
      dimensions: ["date"],
      rowLimit: 1,
    });
  }

  async fetchMetrics(
    auth: ConnectorAuthContext,
    resourceId: string,
    range: DateRange,
  ): Promise<NormalizedMetric[]> {
    const fetchedAt = new Date().toISOString();
    const metrics: NormalizedMetric[] = [];

    // 1. Daily totals (finalized data where available)
    const daily = await this.querySearchAnalytics(auth.accessToken, resourceId, {
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions: ["date"],
      dataState: "final",
      rowLimit: 500,
    });

    for (const row of daily.rows ?? []) {
      const date = row.keys[0];
      metrics.push(
        {
          provider: "GSC",
          resourceId,
          metricKey: "gsc_clicks",
          value: String(row.clicks),
          unit: "count",
          observationDate: date,
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        },
        {
          provider: "GSC",
          resourceId,
          metricKey: "gsc_impressions",
          value: String(row.impressions),
          unit: "count",
          observationDate: date,
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        },
        {
          provider: "GSC",
          resourceId,
          metricKey: "gsc_position",
          value: String(row.position),
          unit: "ratio",
          observationDate: date,
          sourceFetchedAt: fetchedAt,
          isFinal: true,
        },
      );
    }

    // 2. Top queries
    const topQueries = await this.querySearchAnalytics(auth.accessToken, resourceId, {
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions: ["query"],
      dataState: "final",
      rowLimit: 15,
    });

    for (const row of topQueries.rows ?? []) {
      const query = row.keys[0] ?? "";
      metrics.push({
        provider: "GSC",
        resourceId,
        metricKey: "gsc_query_clicks",
        value: String(row.clicks),
        unit: "count",
        dimensions: {
          query,
          impressions: String(row.impressions),
          ctr: String(row.ctr),
          position: String(row.position),
        },
        sourceFetchedAt: fetchedAt,
        isFinal: true,
      });
    }

    // 3. Top pages
    const topPages = await this.querySearchAnalytics(auth.accessToken, resourceId, {
      startDate: range.startDate,
      endDate: range.endDate,
      dimensions: ["page"],
      dataState: "final",
      rowLimit: 15,
    });

    for (const row of topPages.rows ?? []) {
      const page = row.keys[0] ?? "";
      metrics.push({
        provider: "GSC",
        resourceId,
        metricKey: "gsc_page_clicks",
        value: String(row.clicks),
        unit: "count",
        dimensions: {
          page,
          impressions: String(row.impressions),
          ctr: String(row.ctr),
          position: String(row.position),
        },
        sourceFetchedAt: fetchedAt,
        isFinal: true,
      });
    }

    return metrics;
  }

  private async querySearchAnalytics(
    accessToken: string,
    siteUrl: string,
    body: Record<string, unknown>,
  ): Promise<GscSearchAnalyticsResponse> {
    const encoded = encodeURIComponent(siteUrl);
    return fetchJsonWithRetry<GscSearchAnalyticsResponse>(
      `https://www.googleapis.com/webmasters/v3/sites/${encoded}/searchAnalytics/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      { provider: "GSC" },
    );
  }
}
