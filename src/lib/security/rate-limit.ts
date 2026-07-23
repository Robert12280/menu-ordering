import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import { safeLogger } from "@/lib/observability/safe-logger";

interface ConsumeRateLimitRpcResponse {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds?: number;
  retry_after_seconds?: number;
  windowStart?: string;
  window_start?: string;
}

interface RateLimitRpcClient {
  rpc(
    functionName: "consume_rate_limit" | "consume_join_failure_rate_limit",
    arguments_: {
      p_key_hash?: string;
      p_limit?: number;
      p_scope?: string;
      p_window_seconds?: number;
      p_now: string;
      p_device_key_hash?: string;
      p_ip_key_hash?: string;
    },
  ): Promise<{ data: unknown; error: { message?: string } | null }>;
}

interface JoinFailureRateLimitRpcResponse {
  allowed: boolean;
  retryAfterSeconds?: number;
  retry_after_seconds?: number;
}

export class RateLimitExceededError extends Error {
  constructor(
    readonly scope: string,
    readonly retryAfterSeconds: number,
  ) {
    super(scope);
    this.name = "RateLimitExceededError";
  }
}

export class JoinFailureRateLimitExceededError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("join_failure_rate_limited");
    this.name = "JoinFailureRateLimitExceededError";
  }
}

export function fixedWindowStart(now: Date, windowSeconds: number) {
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const bucketStart = nowSeconds - (nowSeconds % windowSeconds);
  return new Date(bucketStart * 1000);
}

export async function consumeRateLimit(options: {
  scope: string;
  key: string;
  limit: number;
  windowSeconds: number;
  now?: Date;
  client?: RateLimitRpcClient;
}) {
  const now = options.now ?? new Date();
  const client =
    options.client ??
    ((createServiceRoleSupabaseClient() as unknown) as RateLimitRpcClient);
  const { data, error } = await client.rpc("consume_rate_limit", {
    p_key_hash: options.key,
    p_limit: options.limit,
    p_scope: options.scope,
    p_window_seconds: options.windowSeconds,
    p_now: now.toISOString(),
  });

  if (error) {
    safeLogger.error("rate_limit_rpc_failed", {
      errorCode: "rate_limit_failed",
      status: "failed",
    });
    throw new Error("rate_limit_failed");
  }

  const parsed = Array.isArray(data)
    ? ((data[0] as ConsumeRateLimitRpcResponse | undefined) ?? null)
    : (data as ConsumeRateLimitRpcResponse | null);
  const retryAfterSeconds = parsed?.retryAfterSeconds ?? parsed?.retry_after_seconds;
  const windowStart = parsed?.windowStart ?? parsed?.window_start;
  if (
    !parsed ||
    typeof parsed.allowed !== "boolean" ||
    typeof parsed.count !== "number" ||
    typeof parsed.remaining !== "number" ||
    typeof retryAfterSeconds !== "number" ||
    typeof windowStart !== "string"
  ) {
    throw new Error("invalid_rate_limit_response");
  }

  if (!parsed.allowed) {
    throw new RateLimitExceededError(options.scope, retryAfterSeconds);
  }

  return {
    allowed: parsed.allowed,
    count: parsed.count,
    remaining: parsed.remaining,
    retryAfterSeconds,
    windowStart,
  };
}

export async function consumeJoinFailureRateLimit(options: {
  ipKey: string;
  deviceKey: string;
  now?: Date;
  client?: RateLimitRpcClient;
}) {
  const now = options.now ?? new Date();
  const client =
    options.client ??
    ((createServiceRoleSupabaseClient() as unknown) as RateLimitRpcClient);
  const { data, error } = await client.rpc("consume_join_failure_rate_limit", {
    p_ip_key_hash: options.ipKey,
    p_device_key_hash: options.deviceKey,
    p_now: now.toISOString(),
  });

  if (error) {
    throw new Error(error.message ?? "join_failure_rate_limit_failed");
  }

  const parsed = Array.isArray(data)
    ? ((data[0] as JoinFailureRateLimitRpcResponse | undefined) ?? null)
    : (data as JoinFailureRateLimitRpcResponse | null);
  const retryAfterSeconds = parsed?.retryAfterSeconds ?? parsed?.retry_after_seconds;
  if (!parsed || typeof parsed.allowed !== "boolean") {
    throw new Error("invalid_join_failure_rate_limit_response");
  }
  if (!parsed.allowed) {
    throw new JoinFailureRateLimitExceededError(retryAfterSeconds ?? 1);
  }

  return {
    allowed: true,
    retryAfterSeconds: retryAfterSeconds ?? 0,
  };
}
