const allowedKeys = [
  "event",
  "roomId",
  "jobId",
  "status",
  "durationMs",
  "attempt",
  "errorCode",
] as const;

type AllowedKey = (typeof allowedKeys)[number];
type SafeFields = Partial<Record<AllowedKey, string | number>>;

function safeOwnValue(fields: Record<string, unknown>, key: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(fields, key)) return undefined;

  try {
    const descriptor = Object.getOwnPropertyDescriptor(fields, key);
    if (!descriptor?.enumerable) return undefined;
    if ("value" in descriptor) return descriptor.value;
    return descriptor.get?.call(fields);
  } catch {
    return undefined;
  }
}

function safeScalar(key: AllowedKey, value: unknown): string | number | undefined {
  if (key === "durationMs" || key === "attempt") {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  }

  return typeof value === "string" ? value : undefined;
}

function sanitize(fields: Record<string, unknown>): SafeFields {
  const sanitized: SafeFields = {};

  for (const key of allowedKeys) {
    if (key === "event") continue;
    const value = safeScalar(key, safeOwnValue(fields, key));
    if (value !== undefined) sanitized[key] = value;
  }

  return sanitized;
}

function emit(
  writer: typeof console.info,
  event: string,
  fields: Record<string, unknown> = {},
) {
  writer(JSON.stringify({ event, ...sanitize(fields) }));
}

export const safeLogger = {
  info(event: string, fields: Record<string, unknown> = {}) {
    emit(console.info, event, fields);
  },
  error(event: string, fields: Record<string, unknown> = {}) {
    emit(console.error, event, fields);
  },
};
