import type { ProviderType } from "@marketingpulse/shared";
import { ConnectorError } from "./types";

export type RetryOptions = {
  maxAttempts?: number;
  baseDelayMs?: number;
  provider: ProviderType | "GOOGLE_OAUTH";
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit,
  options: RetryOptions,
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 400;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, init);
      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { raw: text.slice(0, 400) };
        }
      }

      if (response.ok) {
        return parsed as T;
      }

      const status = response.status;
      const errorMessage = extractGoogleErrorMessage(parsed) || `HTTP ${status}`;

      // 401 or invalid_grant -> requires reauthorization, do not retry
      if (status === 401 || errorMessage.includes("invalid_grant")) {
        throw new ConnectorError({
          provider: options.provider,
          message: errorMessage,
          statusCode: status,
          retryable: false,
          reauthRequired: true,
        });
      }

      // 403 / 400 / 404 -> configuration or permission issue, non-retryable
      if (status === 400 || status === 403 || status === 404) {
        throw new ConnectorError({
          provider: options.provider,
          message: errorMessage,
          statusCode: status,
          retryable: false,
          reauthRequired: false,
        });
      }

      // 429 or 5xx -> retryable with exponential backoff + jitter
      const retryable = status === 429 || status >= 500;
      const err = new ConnectorError({
        provider: options.provider,
        message: errorMessage,
        statusCode: status,
        retryable,
      });

      if (!retryable || attempt === maxAttempts) {
        throw err;
      }

      lastError = err;
    } catch (err) {
      if (err instanceof ConnectorError && !err.retryable) {
        throw err;
      }
      lastError = err;
      if (attempt === maxAttempts) {
        if (err instanceof ConnectorError) throw err;
        throw new ConnectorError({
          provider: options.provider,
          message: err instanceof Error ? err.message : "Network request failed",
          retryable: true,
        });
      }
    }

    const jitter = Math.floor(Math.random() * 200);
    await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter);
  }

  throw lastError instanceof Error
    ? lastError
    : new ConnectorError({
        provider: options.provider,
        message: "Request failed after retries",
        retryable: true,
      });
}

function extractGoogleErrorMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = (Array.isArray(body) ? body[0] : body) as Record<string, unknown> | undefined;
  if (!record || typeof record !== "object") return "";
  if (typeof record.error_description === "string") return record.error_description;
  if (typeof record.error === "string") return record.error;
  if (record.error && typeof record.error === "object") {
    const nested = record.error as Record<string, unknown>;
    const details = nested.details as Array<Record<string, unknown>> | undefined;
    const innerErrors = details?.[0]?.errors as Array<Record<string, unknown>> | undefined;
    const innerMsg = typeof innerErrors?.[0]?.message === "string" ? innerErrors[0].message : "";
    if (typeof nested.message === "string") {
      return innerMsg ? `${nested.message}: ${innerMsg}` : nested.message;
    }
    if (innerMsg) return innerMsg;
  }
  return "";
}
