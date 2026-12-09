import type { DateRange } from "@marketingpulse/shared";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type MonthWindow = {
  /** YYYY-MM */
  monthKey: string;
  /** e.g. "November 2026" */
  label: string;
  /** e.g. "Nov 2026" */
  shortLabel: string;
  range: DateRange;
};

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function formatIsoDate(year: number, month1Based: number, day: number): string {
  return `${year}-${String(month1Based).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function dateToIsoCalendar(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isoCalendarToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function getMonthWindow(year: number, month1Based: number): MonthWindow {
  const lastDay = daysInMonth(year, month1Based);
  const monthKey = `${year}-${String(month1Based).padStart(2, "0")}`;
  return {
    monthKey,
    label: `${MONTH_NAMES[month1Based - 1]} ${year}`,
    shortLabel: `${SHORT_MONTH_NAMES[month1Based - 1]} ${year}`,
    range: {
      startDate: formatIsoDate(year, month1Based, 1),
      endDate: formatIsoDate(year, month1Based, lastDay),
    },
  };
}

/**
 * Returns the previous completed calendar month in the given IANA timezone.
 */
export function getPreviousCompletedMonth(
  timezone = "Asia/Kolkata",
  now = new Date(),
): MonthWindow {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1);

  if (month === 1) {
    return getMonthWindow(year - 1, 12);
  }
  return getMonthWindow(year, month - 1);
}

/**
 * Returns `count` consecutive calendar months ending at the month of `periodEndIso`,
 * ordered chronologically (oldest -> newest).
 * Example: periodEnd="2026-11-30", count=3 -> [Sep 2026, Oct 2026, Nov 2026].
 */
export function getTrailingMonthWindows(periodEndIso: string, count = 3): MonthWindow[] {
  const [yStr, mStr] = periodEndIso.split("-");
  let year = Number(yStr);
  let month = Number(mStr);

  const windows: MonthWindow[] = [];
  for (let i = 0; i < count; i++) {
    windows.unshift(getMonthWindow(year, month));
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return windows;
}

/**
 * Equal-length preceding comparison range for arbitrary custom date ranges.
 */
export function getEqualLengthComparisonRange(range: DateRange): DateRange {
  const start = isoCalendarToUtcDate(range.startDate);
  const end = isoCalendarToUtcDate(range.endDate);
  const spanDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;

  const compEnd = new Date(start.getTime() - 86400000);
  const compStart = new Date(compEnd.getTime() - (spanDays - 1) * 86400000);

  return {
    startDate: dateToIsoCalendar(compStart),
    endDate: dateToIsoCalendar(compEnd),
  };
}

export function formatMonthLabel(isoDate: string): string {
  const [yStr, mStr] = isoDate.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month || month < 1 || month > 12) return isoDate;
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

export function formatComparisonSubtitle(windows: MonthWindow[]): string {
  if (windows.length <= 1) return "";
  const prior = windows.slice(0, -1);
  if (prior.length === 1) {
    return `Compared with ${prior[0]!.label}`;
  }
  const sameYear = prior.every((w) => w.monthKey.slice(0, 4) === prior[0]!.monthKey.slice(0, 4));
  if (sameYear) {
    const names = prior.map((w) => w.label.split(" ")[0]);
    const year = prior[0]!.monthKey.slice(0, 4);
    const last = names.pop();
    return `Compared with ${names.join(", ")} and ${last} ${year}`;
  }
  const labels = prior.map((w) => w.label);
  const last = labels.pop();
  return `Compared with ${labels.join(", ")} and ${last}`;
}
