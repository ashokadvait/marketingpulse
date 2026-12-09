export type ProviderType = "GA4" | "GSC" | "GOOGLE_ADS" | "GOOGLE_BUSINESS";

export type MetricUnit = "count" | "percentage" | "seconds" | "currency" | "ratio";

export type DataQualityState =
  "AVAILABLE" | "PARTIAL" | "DELAYED" | "UNAVAILABLE" | "NO_DATA" | "NOT_CONFIGURED";

export type DateRange = {
  /** ISO calendar date YYYY-MM-DD (inclusive) */
  startDate: string;
  /** ISO calendar date YYYY-MM-DD (inclusive) */
  endDate: string;
};

export type NormalizedMetric = {
  provider: ProviderType;
  resourceId: string;
  metricKey: string;
  /** Decimal-safe serialized numeric string */
  value: string;
  unit: MetricUnit;
  currency?: string;
  dimensions?: Record<string, string>;
  /** ISO calendar date YYYY-MM-DD when applicable */
  observationDate?: string;
  sourceFetchedAt: string;
  isFinal: boolean;
};

export type ApiSuccessResponse<T> = {
  success: true;
  data: T;
  requestId?: string;
};

export type ApiErrorResponse = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
};

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;
