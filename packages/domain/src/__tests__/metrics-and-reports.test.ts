import { describe, expect, it } from "vitest";
import {
  calculateCpa,
  calculateCpc,
  calculateCtr,
  calculateEngagementRate,
  calculateGrowthPercent,
  calculateRoas,
  calculateWeightedAveragePosition,
} from "../metrics/calculator";
import {
  formatComparisonSubtitle,
  getEqualLengthComparisonRange,
  getTrailingMonthWindows,
} from "../metrics/periods";
import { buildReportViewModel } from "../reports/view-model";

describe("Metric calculator rules", () => {
  it("handles growth percentage and zero/null denominators safely", () => {
    expect(calculateGrowthPercent(4610, 3981)).toBeCloseTo(15.8, 1);
    expect(calculateGrowthPercent(100, 0)).toBeNull();
    expect(calculateGrowthPercent(100, null)).toBeNull();
  });

  it("calculates CTR, weighted position, engagement rate, CPC, CPA, and ROAS", () => {
    expect(calculateCtr(4610, 181200)).toBeCloseTo(2.544, 2);
    expect(calculateCtr(10, 0)).toBeNull();

    // Weighted avg position favors higher-impression rows
    expect(
      calculateWeightedAveragePosition([
        { position: 2, impressions: 900 },
        { position: 20, impressions: 100 },
      ]),
    ).toBeCloseTo(3.8, 1);

    expect(calculateEngagementRate(650, 1000)).toBeCloseTo(65, 1);
    expect(calculateCpc(500, 250)).toBeCloseTo(2, 2);
    expect(calculateCpa(500, 0)).toBeNull();
    expect(calculateRoas(2500, 500)).toBeCloseTo(5, 2);
  });
});

describe("Period & 3-month trend utilities", () => {
  it("computes trailing 3-month calendar windows and subtitle", () => {
    const windows = getTrailingMonthWindows("2026-11-30", 3);
    expect(windows.map((w) => w.monthKey)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(formatComparisonSubtitle(windows)).toBe("Compared with September and October 2026");
  });

  it("computes equal-length comparison range across year boundary", () => {
    const comp = getEqualLengthComparisonRange({
      startDate: "2026-01-01",
      endDate: "2026-01-10",
    });
    expect(comp).toEqual({ startDate: "2025-12-22", endDate: "2025-12-31" });
  });
});

describe("buildReportViewModel", () => {
  it("builds 3-month tables, MoM KPI cards, optional Site Health, and partial failure warnings", () => {
    const vm = buildReportViewModel({
      organizationName: "Advait Labs",
      websiteName: "Advait Labs",
      websiteDomain: "advaitlabs.com",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      trendMonths: 3,
      snapshots: [
        {
          provider: "GSC",
          metricKey: "gsc_clicks",
          value: "3981",
          observationDate: "2026-10-15",
          isFinal: true,
        },
        {
          provider: "GSC",
          metricKey: "gsc_impressions",
          value: "158947",
          observationDate: "2026-10-15",
          isFinal: true,
        },
        {
          provider: "GSC",
          metricKey: "gsc_clicks",
          value: "4610",
          observationDate: "2026-11-15",
          isFinal: true,
        },
        {
          provider: "GSC",
          metricKey: "gsc_impressions",
          value: "181200",
          observationDate: "2026-11-15",
          isFinal: true,
        },
        {
          provider: "GA4",
          metricKey: "ga4_key_events",
          value: "104",
          observationDate: "2026-10-15",
          isFinal: true,
        },
        {
          provider: "GA4",
          metricKey: "ga4_key_events",
          value: "127",
          observationDate: "2026-11-15",
          isFinal: true,
        },
      ],
      tasks: [
        { provider: "GSC", status: "SUCCEEDED" },
        { provider: "GA4", status: "SUCCEEDED" },
        { provider: "GOOGLE_ADS", status: "FAILED", error: "Quota exceeded" },
      ],
      manualInput: {
        siteHealthScore: 87,
        siteHealthDeltaPts: 5,
      },
    });

    expect(vm.header.brandName).toBe("ADVAIT LABS");
    expect(vm.header.periodLabel).toBe("November 2026");
    expect(vm.header.comparisonSubtitle).toBe("Compared with September and October 2026");
    expect(vm.kpiCards[0]?.value).toBe("4,610");
    expect(vm.kpiCards[0]?.deltaLabel).toBe("▲ 15.8%");
    expect(vm.kpiCards[1]?.value).toBe("181.2K");
    expect(vm.kpiCards[2]?.value).toBe("127");
    expect(vm.kpiCards[3]?.label).toBe("SITE HEALTH");
    expect(vm.kpiCards[3]?.value).toBe("87%");
    expect(vm.kpiCards[3]?.deltaLabel).toBe("▲ 5 pts");

    // Failed provider is marked UNAVAILABLE with warning, never silently zeroed
    expect(vm.googleAds.state).toBe("UNAVAILABLE");
    expect(vm.warnings.some((w) => w.includes("GOOGLE_ADS"))).toBe(true);
  });
});

