import type { DateRange, NormalizedMetric } from "@marketingpulse/shared";
import { fetchJsonWithRetry } from "./http";
import type { ConnectorAuthContext, DiscoveredResource, MarketingConnector } from "./types";

type GbpAccountsResponse = {
  accounts?: Array<{
    name: string;
    accountName?: string;
  }>;
};

type GbpLocationsResponse = {
  locations?: Array<{
    name: string;
    title?: string;
  }>;
};

type GbpMultiDailyResponse = {
  multiDailyMetricTimeSeries?: Array<{
    dailyMetricTimeSeries?: Array<{
      dailyMetric: string;
      timeSeries?: {
        datedValues?: Array<{
          date: { year: number; month: number; day: number };
          value?: string;
        }>;
      };
    }>;
  }>;
};

const SUPPORTED_GBP_METRICS = [
  "WEBSITE_CLICKS",
  "CALL_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
] as const;

function parseDateParts(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { year: y ?? 2026, month: m ?? 1, day: d ?? 1 };
}

function formatDateParts(d: { year: number; month: number; day: number }): string {
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

export class GoogleBusinessConnector implements MarketingConnector {
  readonly provider = "GOOGLE_BUSINESS" as const;

  async listResources(auth: ConnectorAuthContext): Promise<DiscoveredResource[]> {
    const accountsData = await fetchJsonWithRetry<GbpAccountsResponse>(
      "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
      { headers: { Authorization: `Bearer ${auth.accessToken}` } },
      { provider: "GOOGLE_BUSINESS" },
    );

    const resources: DiscoveredResource[] = [];
    for (const account of accountsData.accounts ?? []) {
      const locationsData = await fetchJsonWithRetry<GbpLocationsResponse>(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${account.name}/locations?readMask=name,title`,
        { headers: { Authorization: `Bearer ${auth.accessToken}` } },
        { provider: "GOOGLE_BUSINESS" },
      );

      for (const loc of locationsData.locations ?? []) {
        resources.push({
          externalId: loc.name, // e.g. locations/123456789
          name: loc.title ?? loc.name,
          resourceType: "GBP_LOCATION",
          metadata: { accountName: account.accountName, accountId: account.name },
        });
      }
    }

    return resources;
  }

  async testConnection(auth: ConnectorAuthContext, resourceId: string): Promise<void> {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 86400 * 1000);
    await this.fetchMetrics(auth, resourceId, {
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
    });
  }

  async fetchMetrics(
    auth: ConnectorAuthContext,
    resourceId: string,
    range: DateRange,
  ): Promise<NormalizedMetric[]> {
    const start = parseDateParts(range.startDate);
    const end = parseDateParts(range.endDate);
    const normalizedLoc = resourceId.startsWith("locations/")
      ? resourceId
      : `locations/${resourceId}`;

    const url = new URL(
      `https://businessprofileperformance.googleapis.com/v1/${normalizedLoc}:fetchMultiDailyMetricsTimeSeries`,
    );
    for (const metric of SUPPORTED_GBP_METRICS) {
      url.searchParams.append("dailyMetrics", metric);
    }
    url.searchParams.set("dailyRange.start_date.year", String(start.year));
    url.searchParams.set("dailyRange.start_date.month", String(start.month));
    url.searchParams.set("dailyRange.start_date.day", String(start.day));
    url.searchParams.set("dailyRange.end_date.year", String(end.year));
    url.searchParams.set("dailyRange.end_date.month", String(end.month));
    url.searchParams.set("dailyRange.end_date.day", String(end.day));

    const data = await fetchJsonWithRetry<GbpMultiDailyResponse>(
      url.toString(),
      { headers: { Authorization: `Bearer ${auth.accessToken}` } },
      { provider: "GOOGLE_BUSINESS" },
    );

    const fetchedAt = new Date().toISOString();
    const metrics: NormalizedMetric[] = [];

    for (const group of data.multiDailyMetricTimeSeries ?? []) {
      for (const series of group.dailyMetricTimeSeries ?? []) {
        const metricKey = `gbp_${series.dailyMetric.toLowerCase()}`;
        for (const item of series.timeSeries?.datedValues ?? []) {
          if (item.value === undefined) continue;
          metrics.push({
            provider: "GOOGLE_BUSINESS",
            resourceId: normalizedLoc,
            metricKey,
            value: item.value,
            unit: "count",
            observationDate: formatDateParts(item.date),
            sourceFetchedAt: fetchedAt,
            isFinal: true,
          });
        }
      }
    }

    return metrics;
  }
}

