export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|authorization|cookie|apikey|api_key|private_key|encrypted/i;

export function redactSensitiveData(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redactSensitiveData);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? "[REDACTED]" : redactSensitiveData(v);
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  child(context: Record<string, unknown>): Logger;
}

export function createLogger(
  service: string,
  level: LogLevel = "info",
  baseContext: Record<string, unknown> = {},
): Logger {
  const minWeight = LEVEL_WEIGHT[level];

  const write = (entryLevel: LogLevel, message: string, meta?: Record<string, unknown>) => {
    if (LEVEL_WEIGHT[entryLevel] < minWeight) return;
    const record = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      service,
      message,
      ...(redactSensitiveData({ ...baseContext, ...meta }) as Record<string, unknown>),
    };
    const line = JSON.stringify(record);
    if (entryLevel === "error") {
      console.error(line);
    } else if (entryLevel === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    debug: (msg, meta) => write("debug", msg, meta),
    info: (msg, meta) => write("info", msg, meta),
    warn: (msg, meta) => write("warn", msg, meta),
    error: (msg, meta) => write("error", msg, meta),
    child: (context) => createLogger(service, level, { ...baseContext, ...context }),
  };
}
