import { beforeEach, describe, expect, it, vi } from "vitest";

const { createRoom, ensureAnonymousHostSession } = vi.hoisted(() => ({
  createRoom: vi.fn(),
  ensureAnonymousHostSession: vi.fn(),
}));
const { readServerEnv } = vi.hoisted(() => ({ readServerEnv: vi.fn() }));
const { RoomRateLimitError } = vi.hoisted(() => {
  class MockRoomRateLimitError extends Error {
    constructor(
      readonly retryAfterSeconds: number,
    ) {
      super("room_rate_limited");
      this.name = "RoomRateLimitError";
    }
  }
  return { RoomRateLimitError: MockRoomRateLimitError };
});
const { requestKey, resolveClientIp } = vi.hoisted(() => ({
  requestKey: vi.fn(),
  resolveClientIp: vi.fn(),
}));

vi.mock("@/features/rooms/server/rooms", () => ({
  createRoom,
  ensureAnonymousHostSession,
  RoomRateLimitError,
}));
vi.mock("@/lib/env/server", () => ({ readServerEnv }));
vi.mock("@/lib/security/request-identity", () => ({
  requestKey,
  resolveClientIp,
}));

import { POST } from "./route";

describe("POST /api/rooms", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readServerEnv.mockReturnValue({
      NODE_ENV: "test",
      RATE_LIMIT_HMAC_SECRET: "rate-limit-secret",
    });
    resolveClientIp.mockResolvedValue("198.51.100.7");
    ensureAnonymousHostSession.mockResolvedValue({
      client: { kind: "user-client" },
      userId: "host-user-123",
    });
    requestKey.mockImplementation(async (value: string, secret: string) => {
      return `${secret}:${value}`;
    });
  });

  it("creates an anonymous host room after consuming both room-creation buckets", async () => {
    createRoom.mockResolvedValue({
      id: "10000000-0000-0000-0000-000000000001",
    });

    const response = await POST(
      new Request("http://localhost:3000/api/rooms", { method: "POST" }),
    );

    expect(response.status).toBe(201);
    expect(resolveClientIp).toHaveBeenCalledOnce();
    expect(createRoom).toHaveBeenCalledWith({
      client: { kind: "user-client" },
      ensureSession: false,
      userKeyHash: "rate-limit-secret:host-user-123",
      ipKeyHash: "rate-limit-secret:198.51.100.7",
    });
    await expect(response.json()).resolves.toEqual({
      roomId: "10000000-0000-0000-0000-000000000001",
    });
  });

  it("maps a creation limit to HTTP 429 with Retry-After", async () => {
    createRoom.mockRejectedValueOnce(new RoomRateLimitError(173));

    const response = await POST(
      new Request("http://localhost:3000/api/rooms", { method: "POST" }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("173");
    await expect(response.json()).resolves.toEqual({
      error: { code: "rate_limited" },
    });
  });

  it("returns a safe error when room creation fails", async () => {
    createRoom.mockRejectedValue(new Error("secret auth response"));

    const response = await POST(
      new Request("http://localhost:3000/api/rooms", { method: "POST" }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "room_creation_failed" },
    });
  });
});
