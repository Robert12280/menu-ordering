import { describe, expect, it, vi } from "vitest";
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));
import {
  JoinFailureRateLimitExceededError,
  consumeJoinFailureRateLimit,
  consumeRateLimit,
  fixedWindowStart,
} from "./rate-limit";

describe("rate limiting", () => {
  it("uses deterministic fixed-window boundaries", () => {
    expect(
      fixedWindowStart(new Date("2026-07-23T12:09:59.999Z"), 600).toISOString(),
    ).toBe("2026-07-23T12:00:00.000Z");
    expect(
      fixedWindowStart(new Date("2026-07-23T12:10:00.000Z"), 600).toISOString(),
    ).toBe("2026-07-23T12:10:00.000Z");
  });

  it("returns remaining quota while under the threshold", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        allowed: true,
        count: 4,
        remaining: 1,
        retryAfterSeconds: 0,
        windowStart: "2026-07-23T12:00:00.000Z",
      },
      error: null,
    });

    await expect(
      consumeRateLimit({
        scope: "create:user",
        key: "host-key",
        limit: 5,
        windowSeconds: 3600,
        now: new Date("2026-07-23T12:15:00.000Z"),
        client: { rpc },
      }),
    ).resolves.toMatchObject({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    });
  });

  it("throws a typed error with Retry-After when the threshold is exceeded", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        allowed: false,
        count: 6,
        remaining: 0,
        retryAfterSeconds: 271,
        windowStart: "2026-07-23T12:00:00.000Z",
      },
      error: null,
    });

    await expect(
      consumeRateLimit({
        scope: "join-failure:ip",
        key: "join-ip",
        limit: 10,
        windowSeconds: 600,
        now: new Date("2026-07-23T12:05:29.000Z"),
        client: { rpc },
      }),
    ).rejects.toMatchObject({
      scope: "join-failure:ip",
      retryAfterSeconds: 271,
    });
  });

  it("passes the exact configured thresholds through to the atomic RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        allowed: true,
        count: 1,
        remaining: 19,
        retryAfterSeconds: 0,
        windowStart: "2026-07-23T12:00:00.000Z",
      },
      error: null,
    });

    await consumeRateLimit({
      scope: "create:ip",
      key: "198.51.100.7",
      limit: 20,
      windowSeconds: 3600,
      now: new Date("2026-07-23T12:15:00.000Z"),
      client: { rpc },
    });

    expect(rpc).toHaveBeenCalledWith("consume_rate_limit", {
      p_key_hash: "198.51.100.7",
      p_limit: 20,
      p_scope: "create:ip",
      p_window_seconds: 3600,
      p_now: "2026-07-23T12:15:00.000Z",
    });
  });

  it("consumes join-failure IP and device buckets through one RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        allowed: true,
        retryAfterSeconds: 0,
      },
      error: null,
    });

    await expect(
      consumeJoinFailureRateLimit({
        ipKey: "ip-key",
        deviceKey: "device-key",
        now: new Date("2026-07-23T12:15:00.000Z"),
        client: { rpc },
      }),
    ).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });

    expect(rpc).toHaveBeenCalledWith("consume_join_failure_rate_limit", {
      p_ip_key_hash: "ip-key",
      p_device_key_hash: "device-key",
      p_now: "2026-07-23T12:15:00.000Z",
    });
  });

  it("throws a typed error when the atomic join-failure RPC rejects the request", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        allowed: false,
        retryAfterSeconds: 271,
      },
      error: null,
    });

    await expect(
      consumeJoinFailureRateLimit({
        ipKey: "ip-key",
        deviceKey: "device-key",
        client: { rpc },
      }),
    ).rejects.toBeInstanceOf(JoinFailureRateLimitExceededError);
  });

  it("logs only a fixed code when the rate-limit RPC itself fails", async () => {
    const leaked = "Bearer secret-token";
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: `backend said ${leaked}` },
    });

    await expect(
      consumeRateLimit({
        scope: "create:user",
        key: "host-key",
        limit: 5,
        windowSeconds: 3600,
        client: { rpc },
      }),
    ).rejects.toThrow("rate_limit_failed");

    expect(safeLogger.error).toHaveBeenCalledWith("rate_limit_rpc_failed", {
      errorCode: "rate_limit_failed",
      status: "failed",
    });
  });
});
