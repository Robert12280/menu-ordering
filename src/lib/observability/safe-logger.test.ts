import { afterEach, describe, expect, it, vi } from "vitest";
import { safeLogger } from "./safe-logger";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("safeLogger", () => {
  it("emits only the exact allowlist and keeps the event argument authoritative", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const leaked = "0123456789abcdef0123456789abcdef";

    safeLogger.info("join_room_failed", {
      event: "attacker_override",
      roomId: "room-1",
      jobId: "job-1",
      status: "retryable",
      durationMs: 125,
      attempt: 2,
      errorCode: "auth_failed",
      inviteToken: leaked,
      authorization: `Bearer ${leaked}`,
      nickname: "小美",
      rawModelOutput: { leaked },
    } as Record<string, unknown>);

    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]?.[0]).toBe(
      JSON.stringify({
        event: "join_room_failed",
        roomId: "room-1",
        jobId: "job-1",
        status: "retryable",
        durationMs: 125,
        attempt: 2,
        errorCode: "auth_failed",
      }),
    );
  });

  it("drops unknown, nested, error, symbol, getter, and non-finite values without crashing", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const leaked = "sk_live_sensitive";
    const symbol = Symbol("secret");
    const fields = Object.create({ roomId: "prototype-room" }) as Record<
      string | symbol,
      unknown
    >;

    Object.defineProperty(fields, "status", {
      enumerable: true,
      get() {
        throw new Error(`getter:${leaked}`);
      },
    });
    Object.assign(fields, {
      roomId: { nested: leaked },
      jobId: "job-2",
      durationMs: Number.POSITIVE_INFINITY,
      attempt: Number.NaN,
      errorCode: new Error(`boom:${leaked}`),
      nested: { leaked },
      [symbol]: leaked,
    });

    expect(() =>
      safeLogger.error("cleanup_failed", fields as Record<string, unknown>),
    ).not.toThrow();
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0]?.[0]).toBe(
      JSON.stringify({
        event: "cleanup_failed",
        jobId: "job-2",
      }),
    );
  });

  it("never executes an allowlisted accessor getter even when it returns a sensitive string", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const getter = vi.fn(() => "Bearer highly-sensitive-token");
    const fields = {} as Record<string, unknown>;

    Object.defineProperty(fields, "status", {
      enumerable: true,
      get: getter,
    });
    fields.roomId = "room-9";

    expect(() => safeLogger.info("join_room_failed", fields)).not.toThrow();
    expect(getter).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]?.[0]).toBe(
      JSON.stringify({
        event: "join_room_failed",
        roomId: "room-9",
      }),
    );
  });

  it("drops all fields and still emits authoritative event JSON when proxy traps throw", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fields = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error("descriptor trap leaked secret");
        },
        has() {
          throw new Error("has trap leaked secret");
        },
        ownKeys() {
          throw new Error("keys trap leaked secret");
        },
      },
    ) as Record<string, unknown>;

    expect(() => safeLogger.error("cleanup_failed", fields)).not.toThrow();
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0]?.[0]).toBe(
      JSON.stringify({
        event: "cleanup_failed",
      }),
    );
  });
});
