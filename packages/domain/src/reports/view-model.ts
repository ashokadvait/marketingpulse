import type { DataQualityState, ProviderType } from "@marketingpulse/shared";
import {
  CALCULATION_VERSION,
  calculateCpc,
  calculateCtr,
  calculateEngagementRate,
  calculateGrowthPercent,
  calculateRoas,
  calculateWeightedAveragePosition,
  formatCompactNumber,
  formatCurrency,
  formatPercent,
} from "../metrics/calculator";
import {
  dateToIsoCalendar,
  formatComparisonSubtitle,
  formatMonthLabel,
  getTrailingMonthWindows,
} from "../metrics/periods";

export type ReportKpiCard = {
  label: string;
  value: string;
  deltaLabel: string | null;
  deltaDirection: "up" | "down" | "neutral";
  source: string;
};

export type GscMonthlyRow = {
  month: string;
  clicks: string;
  impressions: string;
  ctr: string;
  position: string;
};

export type Ga4MonthlyRow = {
  month: string;
  sessions: string;
  users: string;
  engagedSessions: string;
  engagementRate: string;
  keyEvents: string;
};

export type AdsMonthlyRow = {
  month: string;
  spend: string;
  clicks: string;
  cpc: string;
  conversions: string;
  roas: string;
};

export type GbpMonthlyRow = {
  month: string;
  websiteClicks: string;
  callClicks: string;
  directions: string;
  impressions: string;
};

export type ManualReportInput = {
  siteHealthScore?: number;
  siteHealthDeltaPts?: number;
  workSummaryCompleted?: string[];
  workSummaryNextActions?: string[];
};

export type ReportViewModel = {
  calculationVersion: string;
  generatedAt: string;
  header: {
    brandName: string;
    title: string;
    websiteName: string;
    websiteDomain: string;
    periodLabel: string;
    comparisonSubtitle: string;
    momCaption: string;
    primaryColor: string;
    accentColor: string;
  };
  greeting: string;
  summaryText: string;
  kpiCards: ReportKpiCard[];
  gsc: {
    state: DataQualityState;
    monthlyRows: GscMonthlyRow[];
    topQueries: Array<{ query: string; clicks: string; impressions: string; position: string }>;
    topPages: Array<{ page: string; clicks: string; impressions: string }>;
  };
  ga4: {
    state: DataQualityState;
    monthlyRows: Ga4MonthlyRow[];
    channels: Array<{ channel: string; sessions: string; keyEvents: string }>;
  };
  googleAds: {
    state: DataQualityState;
    currency: string;
    monthlyRows: AdsMonthlyRow[];
  };
  googleBusiness: {
    state: DataQualityState;
    monthlyRows: GbpMonthlyRow[];
  };
  workSummary: {
    completed: string[];
    nextActions: string[];
  } | null;
  dataNotes: string[];
  warnings: string[];
  webReportUrl?: string;
};

export type SnapshotInput = {
  provider: ProviderType;
  metricKey: string;
  value: { toString(): string } | string | number;
  currency?: string | null;
  dimensions?: unknown;
  observationDate?: Date | string | null;
  isFinal: boolean;
};

export type TaskStatusInput = {
  provider: ProviderType;
  status: string;
  error?: string | null;
};

function toNum(v: SnapshotInput["value"]): number {
  const n = Number(typeof v === "object" && v !== null ? v.toString() : v);
  return Number.isFinite(n) ? n : 0;
}

function getMonthKey(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (typeof d === "string") return d.slice(0, 7);
  return dateToIsoCalendar(d).slice(0, 7);
}

export function buildReportViewModel(params: {
  organizationName: string;
  websiteName: string;
  websiteDomain: string;
  periodStart: Date | string;
  periodEnd: Date | string;
  trendMonths?: number;
  theme?: { primaryColor?: string; accentColor?: string } | null;
  snapshots: SnapshotInput[];
  tasks: TaskStatusInput[];
  manualInput?: ManualReportInput | null;
  webReportUrl?: string;
}): ReportViewModel {
  const periodEndIso =
    typeof params.periodEnd === "string"
      ? params.periodEnd.slice(0, 10)
      : dateToIsoCalendar(params.periodEnd);

  const windows = getTrailingMonthWindows(periodEndIso, params.trendMonths ?? 3);
  const currentWindow = windows[windows.length - 1]!;
  const previousWindow = windows.length >= 2 ? windows[windows.length - 2]! : null;

  const taskByProvider = new Map<ProviderType, TaskStatusInput>();
  for (const t of params.tasks) {
    taskByProvider.set(t.provider, t);
  }

  const resolveState = (provider: ProviderType, hasRows: boolean): DataQualityState => {
    const task = taskByProvider.get(provider);
    if (!task) return hasRows ? "AVAILABLE" : "NOT_CONFIGURED";
    if (task.status === "FAILED") return "UNAVAILABLE";
    return hasRows ? "AVAILABLE" : "NO_DATA";
  };

  // --- GSC Aggregation ---
  const gscSnaps = params.snapshots.filter((s) => s.provider === "GSC");
  const gscMonthlyNums = windows.map((w) => {
    const monthSnaps = gscSnaps.filter((s) => getMonthKey(s.observationDate) === w.monthKey);
    const clicks = monthSnaps
      .filter((s) => s.metricKey === "gsc_clicks")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const impressions = monthSnaps
      .filter((s) => s.metricKey === "gsc_impressions")
      .reduce((sum, s) => sum + toNum(s.value), 0);

    // Pair daily position with daily impressions for weighted avg position
    const dailyImpr = new Map<string, number>();
    for (const s of monthSnaps.filter((x) => x.metricKey === "gsc_impressions")) {
      const k =
        typeof s.observationDate === "string"
          ? s.observationDate.slice(0, 10)
          : s.observationDate
            ? dateToIsoCalendar(s.observationDate)
            : "";
      if (k) dailyImpr.set(k, (dailyImpr.get(k) ?? 0) + toNum(s.value));
    }
    const posRows = monthSnaps
      .filter((s) => s.metricKey === "gsc_position")
      .map((s) => {
        const k =
          typeof s.observationDate === "string"
            ? s.observationDate.slice(0, 10)
            : s.observationDate
              ? dateToIsoCalendar(s.observationDate)
              : "";
        return { position: toNum(s.value), impressions: dailyImpr.get(k) ?? 1 };
      });

    const ctr = calculateCtr(clicks, impressions);
    const avgPos = calculateWeightedAveragePosition(posRows);
    return { window: w, clicks, impressions, ctr, avgPos, hasData: monthSnaps.length > 0 };
  });

  const gscMonthlyRows: GscMonthlyRow[] = gscMonthlyNums.map((m) => ({
    month: m.window.shortLabel,
    clicks: m.hasData ? formatCompactNumber(m.clicks) : "—",
    impressions: m.hasData ? formatCompactNumber(m.impressions) : "—",
    ctr: m.hasData ? formatPercent(m.ctr) : "—",
    position: m.hasData && m.avgPos !== null ? m.avgPos.toFixed(1) : "—",
  }));

  const topQueries = gscSnaps
    .filter((s) => s.metricKey === "gsc_query_clicks")
    .sort((a, b) => toNum(b.value) - toNum(a.value))
    .slice(0, 10)
    .map((s) => {
      const dims = (s.dimensions ?? {}) as Record<string, string>;
      return {
        query: dims.query ?? "",
        clicks: formatCompactNumber(toNum(s.value)),
        impressions: formatCompactNumber(Number(dims.impressions ?? 0)),
        position: dims.position ? Number(dims.position).toFixed(1) : "—",
      };
    });

  const topPages = gscSnaps
    .filter((s) => s.metricKey === "gsc_page_clicks")
    .sort((a, b) => toNum(b.value) - toNum(a.value))
    .slice(0, 10)
    .map((s) => {
      const dims = (s.dimensions ?? {}) as Record<string, string>;
      return {
        page: dims.page ?? "",
        clicks: formatCompactNumber(toNum(s.value)),
        impressions: formatCompactNumber(Number(dims.impressions ?? 0)),
      };
    });

  // --- GA4 Aggregation ---
  const ga4Snaps = params.snapshots.filter((s) => s.provider === "GA4");
  const ga4MonthlyNums = windows.map((w) => {
    const monthSnaps = ga4Snaps.filter((s) => getMonthKey(s.observationDate) === w.monthKey);
    const sessions = monthSnaps
      .filter((s) => s.metricKey === "ga4_sessions")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const users = monthSnaps
      .filter((s) => s.metricKey === "ga4_total_users")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const engagedSessions = monthSnaps
      .filter((s) => s.metricKey === "ga4_engaged_sessions")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const keyEvents = monthSnaps
      .filter((s) => s.metricKey === "ga4_key_events")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const engagementRate = calculateEngagementRate(engagedSessions, sessions);
    return {
      window: w,
      sessions,
      users,
      engagedSessions,
      engagementRate,
      keyEvents,
      hasData: monthSnaps.length > 0,
    };
  });

  const ga4MonthlyRows: Ga4MonthlyRow[] = ga4MonthlyNums.map((m) => ({
    month: m.window.shortLabel,
    sessions: m.hasData ? formatCompactNumber(m.sessions) : "—",
    users: m.hasData ? formatCompactNumber(m.users) : "—",
    engagedSessions: m.hasData ? formatCompactNumber(m.engagedSessions) : "—",
    engagementRate: m.hasData ? formatPercent(m.engagementRate) : "—",
    keyEvents: m.hasData ? formatCompactNumber(m.keyEvents) : "—",
  }));

  const channelMap = new Map<string, { sessions: number; keyEvents: number }>();
  for (const s of ga4Snaps) {
    if (s.metricKey === "ga4_channel_sessions" || s.metricKey === "ga4_channel_key_events") {
      const dims = (s.dimensions ?? {}) as Record<string, string>;
      const ch = dims.channel ?? "Other";
      const entry = channelMap.get(ch) ?? { sessions: 0, keyEvents: 0 };
      if (s.metricKey === "ga4_channel_sessions") entry.sessions += toNum(s.value);
      if (s.metricKey === "ga4_channel_key_events") entry.keyEvents += toNum(s.value);
      channelMap.set(ch, entry);
    }
  }
  const channels = [...channelMap.entries()]
    .sort((a, b) => b[1].sessions - a[1].sessions)
    .slice(0, 8)
    .map(([channel, vals]) => ({
      channel,
      sessions: formatCompactNumber(vals.sessions),
      keyEvents: formatCompactNumber(vals.keyEvents),
    }));

  // --- Google Ads Aggregation ---
  const adsSnaps = params.snapshots.filter((s) => s.provider === "GOOGLE_ADS");
  const adsCurrency = adsSnaps.find((s) => s.currency)?.currency ?? "INR";
  const adsMonthlyRows: AdsMonthlyRow[] = windows.map((w) => {
    const monthSnaps = adsSnaps.filter((s) => getMonthKey(s.observationDate) === w.monthKey);
    const spend = monthSnaps
      .filter((s) => s.metricKey === "ads_cost")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const clicks = monthSnaps
      .filter((s) => s.metricKey === "ads_clicks")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const conversions = monthSnaps
      .filter((s) => s.metricKey === "ads_conversions")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const convValue = monthSnaps
      .filter((s) => s.metricKey === "ads_conversions_value")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const cpc = calculateCpc(spend, clicks);
    const roas = calculateRoas(convValue, spend);
    const hasData = monthSnaps.length > 0;
    return {
      month: w.shortLabel,
      spend: hasData ? formatCurrency(spend, adsCurrency) : "—",
      clicks: hasData ? formatCompactNumber(clicks) : "—",
      cpc: hasData ? formatCurrency(cpc, adsCurrency) : "—",
      conversions: hasData ? formatCompactNumber(conversions) : "—",
      roas: hasData && roas !== null ? `${roas.toFixed(2)}x` : "—",
    };
  });

  // --- Google Business Profile Aggregation ---
  const gbpSnaps = params.snapshots.filter((s) => s.provider === "GOOGLE_BUSINESS");
  const gbpMonthlyRows: GbpMonthlyRow[] = windows.map((w) => {
    const monthSnaps = gbpSnaps.filter((s) => getMonthKey(s.observationDate) === w.monthKey);
    const websiteClicks = monthSnaps
      .filter((s) => s.metricKey === "gbp_website_clicks")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const callClicks = monthSnaps
      .filter((s) => s.metricKey === "gbp_call_clicks")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const directions = monthSnaps
      .filter((s) => s.metricKey === "gbp_business_direction_requests")
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const impressions = monthSnaps
      .filter((s) => s.metricKey.startsWith("gbp_business_impressions_"))
      .reduce((sum, s) => sum + toNum(s.value), 0);
    const hasData = monthSnaps.length > 0;
    return {
      month: w.shortLabel,
      websiteClicks: hasData ? formatCompactNumber(websiteClicks) : "—",
      callClicks: hasData ? formatCompactNumber(callClicks) : "—",
      directions: hasData ? formatCompactNumber(directions) : "—",
      impressions: hasData ? formatCompactNumber(impressions) : "—",
    };
  });

  // --- Top 4 KPI Cards (MoM delta: current vs previous month) ---
  const curGsc = gscMonthlyNums[gscMonthlyNums.length - 1]!;
  const prevGsc = gscMonthlyNums.length >= 2 ? gscMonthlyNums[gscMonthlyNums.length - 2]! : null;
  const curGa4 = ga4MonthlyNums[ga4MonthlyNums.length - 1]!;
  const prevGa4 = ga4MonthlyNums.length >= 2 ? ga4MonthlyNums[ga4MonthlyNums.length - 2]! : null;

  const clicksDelta = calculateGrowthPercent(
    curGsc.hasData ? curGsc.clicks : null,
    prevGsc?.hasData ? prevGsc.clicks : null,
  );
  const imprDelta = calculateGrowthPercent(
    curGsc.hasData ? curGsc.impressions : null,
    prevGsc?.hasData ? prevGsc.impressions : null,
  );
  const convDelta = calculateGrowthPercent(
    curGa4.hasData ? curGa4.keyEvents : null,
    prevGa4?.hasData ? prevGa4.keyEvents : null,
  );
  const sessDelta = calculateGrowthPercent(
    curGa4.hasData ? curGa4.sessions : null,
    prevGa4?.hasData ? prevGa4.sessions : null,
  );

  const formatDelta = (
    pct: number | null,
  ): { label: string | null; direction: "up" | "down" | "neutral" } => {
    if (pct === null) return { label: null, direction: "neutral" };
    if (pct > 0) return { label: `▲ ${pct.toFixed(1)}%`, direction: "up" };
    if (pct < 0) return { label: `▼ ${Math.abs(pct).toFixed(1)}%`, direction: "down" };
    return { label: "0.0%", direction: "neutral" };
  };

  const clicksD = formatDelta(clicksDelta);
  const imprD = formatDelta(imprDelta);
  const convD = formatDelta(convDelta);
  const sessD = formatDelta(sessDelta);

  const fourthCard: ReportKpiCard =
    params.manualInput?.siteHealthScore !== undefined
      ? {
          label: "SITE HEALTH",
          value: `${params.manualInput.siteHealthScore}%`,
          deltaLabel:
            params.manualInput.siteHealthDeltaPts !== undefined
              ? `${params.manualInput.siteHealthDeltaPts >= 0 ? "▲" : "▼"} ${Math.abs(params.manualInput.siteHealthDeltaPts)} pts`
              : null,
          deltaDirection:
            params.manualInput.siteHealthDeltaPts === undefined
              ? "neutral"
              : params.manualInput.siteHealthDeltaPts >= 0
                ? "up"
                : "down",
          source: "Manual Input",
        }
      : {
          label: "SESSIONS",
          value: curGa4.hasData ? formatCompactNumber(curGa4.sessions) : "N/A",
          deltaLabel: sessD.label,
          deltaDirection: sessD.direction,
          source: "Google Analytics 4",
        };

  const kpiCards: ReportKpiCard[] = [
    {
      label: "ORGANIC CLICKS",
      value: curGsc.hasData ? formatCompactNumber(curGsc.clicks) : "N/A",
      deltaLabel: clicksD.label,
      deltaDirection: clicksD.direction,
      source: "Google Search Console",
    },
    {
      label: "IMPRESSIONS",
      value: curGsc.hasData ? formatCompactNumber(curGsc.impressions) : "N/A",
      deltaLabel: imprD.label,
      deltaDirection: imprD.direction,
      source: "Google Search Console",
    },
    {
      label: "CONVERSIONS",
      value: curGa4.hasData ? formatCompactNumber(curGa4.keyEvents) : "N/A",
      deltaLabel: convD.label,
      deltaDirection: convD.direction,
      source: "Google Analytics 4",
    },
    fourthCard,
  ];

  // Deterministic 1-line intro summary (no LLM required)
  const highlights: string[] = [];
  if (clicksDelta !== null) {
    highlights.push(
      `organic clicks ${clicksDelta >= 0 ? "grew" : "declined"} ${Math.abs(clicksDelta).toFixed(1)}%`,
    );
  }
  if (convDelta !== null) {
    highlights.push(
      `conversions ${convDelta >= 0 ? "grew" : "declined"} ${Math.abs(convDelta).toFixed(1)}%`,
    );
  }
  if (params.manualInput?.siteHealthScore !== undefined) {
    highlights.push(`site health reached ${params.manualInput.siteHealthScore}%`);
  }

  const periodLabel = formatMonthLabel(periodEndIso);
  const summaryText =
    highlights.length > 0
      ? `Here is the website performance report for ${params.websiteName} for ${periodLabel}. Month-over-month, ${highlights.join(", ")}.`
      : `Here is the website performance report for ${params.websiteName} for ${periodLabel}.`;

  const warnings: string[] = [];
  for (const task of params.tasks) {
    if (task.status === "FAILED") {
      warnings.push(
        `${task.provider} data could not be collected (${task.error ?? "provider error"}). Values are marked unavailable rather than zero.`,
      );
    }
  }

  const dataNotes: string[] = [
    "All metrics and comparisons are computed deterministically from connected provider APIs.",
    "Google Search Console CTR is recalculated from period totals; average position is weighted by impressions.",
    "Google Analytics 4 key events and Google Ads attributed conversions are reported separately due to different attribution models.",
  ];
  if (params.manualInput?.siteHealthScore !== undefined) {
    dataNotes.push("Site Health score is manually entered by your agency team.");
  }

  const workSummary =
    params.manualInput?.workSummaryCompleted?.length ||
    params.manualInput?.workSummaryNextActions?.length
      ? {
          completed: params.manualInput.workSummaryCompleted ?? [],
          nextActions: params.manualInput.workSummaryNextActions ?? [],
        }
      : null;

  return {
    calculationVersion: CALCULATION_VERSION,
    generatedAt: new Date().toISOString(),
    header: {
      brandName: params.organizationName.toUpperCase(),
      title: "Website Performance Report",
      websiteName: params.websiteName,
      websiteDomain: params.websiteDomain,
      periodLabel,
      comparisonSubtitle: formatComparisonSubtitle(windows),
      momCaption: previousWindow
        ? `Changes are ${currentWindow.label} vs ${previousWindow.label}`
        : `Reporting period: ${currentWindow.label}`,
      primaryColor: params.theme?.primaryColor ?? "#0d1821",
      accentColor: params.theme?.accentColor ?? "#2874A6",
    },
    greeting: "Hi Team,",
    summaryText,
    kpiCards,
    gsc: {
      state: resolveState("GSC", gscSnaps.length > 0),
      monthlyRows: gscMonthlyRows,
      topQueries,
      topPages,
    },
    ga4: {
      state: resolveState("GA4", ga4Snaps.length > 0),
      monthlyRows: ga4MonthlyRows,
      channels,
    },
    googleAds: {
      state: resolveState("GOOGLE_ADS", adsSnaps.length > 0),
      currency: adsCurrency,
      monthlyRows: adsMonthlyRows,
    },
    googleBusiness: {
      state: resolveState("GOOGLE_BUSINESS", gbpSnaps.length > 0),
      monthlyRows: gbpMonthlyRows,
    },
    workSummary,
    dataNotes,
    warnings,
    webReportUrl: params.webReportUrl,
  };
}

