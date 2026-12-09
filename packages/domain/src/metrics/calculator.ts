export const CALCULATION_VERSION = "1.0.0";

/**
 * ((current - previous) / previous) * 100
 * Returns null if previous is 0, null, or undefined (never fabricates Infinity/NaN).
 */
export function calculateGrowthPercent(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (current === null || current === undefined) return null;
  if (previous === null || previous === undefined || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/**
 * (totalClicks / totalImpressions) * 100 — always calculated from totals.
 */
export function calculateCtr(clicks: number, impressions: number): number | null {
  if (impressions <= 0) return null;
  return (clicks / impressions) * 100;
}

/**
 * Weighted average position using impressions as weights.
 */
export function calculateWeightedAveragePosition(
  rows: Array<{ position: number; impressions: number }>,
): number | null {
  let weightedSum = 0;
  let totalImpressions = 0;
  for (const row of rows) {
    if (row.impressions > 0 && row.position > 0) {
      weightedSum += row.position * row.impressions;
      totalImpressions += row.impressions;
    }
  }
  if (totalImpressions === 0) return null;
  return weightedSum / totalImpressions;
}

/**
 * (engagedSessions / sessions) * 100 — never averages daily percentages.
 */
export function calculateEngagementRate(engagedSessions: number, sessions: number): number | null {
  if (sessions <= 0) return null;
  return (engagedSessions / sessions) * 100;
}

/**
 * (conversions / denominator) * 100
 */
export function calculateConversionRate(conversions: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return (conversions / denominator) * 100;
}

/**
 * totalCost / totalClicks
 */
export function calculateCpc(cost: number, clicks: number): number | null {
  if (clicks <= 0) return null;
  return cost / clicks;
}

/**
 * totalCost / attributedConversions
 */
export function calculateCpa(cost: number, conversions: number): number | null {
  if (conversions <= 0) return null;
  return cost / conversions;
}

/**
 * attributedConversionValue / adSpend
 */
export function calculateRoas(conversionValue: number, cost: number): number | null {
  if (cost <= 0) return null;
  return conversionValue / cost;
}

export function formatCompactNumber(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "N/A";
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(value) >= 10_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

export function formatPercent(value: number | null, decimals = 1): string {
  if (value === null || Number.isNaN(value)) return "N/A";
  return `${value.toFixed(decimals)}%`;
}

export function formatCurrency(value: number | null, currency = "INR"): string {
  if (value === null || Number.isNaN(value)) return "N/A";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

