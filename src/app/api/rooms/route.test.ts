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
const { requestKey } = vi.hoisted(() => ({
  requestKey: vi.fn(),
}));

vi.mock("@/features/rooms/server/rooms", () => ({
  createRoom,
  ensureAnonymousHostSession,
  RoomRateLimitError,
}));
vi.mock("@/lib/env/server", () => ({ readServerEnv }));
vi.mock("@/lib/security/request-identity", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security/request-identity")>(
    "@/lib/security/request-identity",
  );
  return {
    ...actual,
    requestKey,
  };
});

import { POST } from "./route";

describe("POST /api/rooms", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readServerEnv.mockReturnValue({
      NODE_ENV: "test",
      RATE_LIMIT_HMAC_SECRET: "rate-limit-secret",
    });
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
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "x-forwarded-for": "::ffff:198.51.100.7",
        },
      }),
    );

    expect(response.status).toBe(201);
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
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "x-forwarded-for": "198.51.100.7",
        },
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("173");
    await expect(response.json()).resolves.toEqual({
      error: { code: "rate_limited" },
    });
  });

  it("ignores spoofed production x-forwarded-for when Vercel's trusted header is absent", async () => {
    readServerEnv.mockReturnValue({
      NODE_ENV: "production",
      RATE_LIMIT_HMAC_SECRET: "rate-limit-secret",
    });

    const response = await POST(
      new Request("https://example.com/api/rooms", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "example.com",
          origin: "https://example.com",
          "x-forwarded-for": "198.51.100.7",
        },
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "request_identity_failed" },
    });
    expect(createRoom).not.toHaveBeenCalled();
  });

  it("returns a safe error when room creation fails", async () => {
    createRoom.mockRejectedValue(new Error("secret auth response"));

    const response = await POST(
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "x-forwarded-for": "198.51.100.7",
        },
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "room_creation_failed" },
    });
  });

  it.each([
    [
      "hostile Origin",
      {
        "content-type": "application/json",
        host: "localhost:3000",
        origin: "https://evil.test",
      },
      403,
      "cross_origin_request",
    ],
    [
      "missing Host",
      {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      403,
      "cross_origin_request",
    ],
    [
      "wrong content-type",
      {
        "content-type": "text/plain",
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
      415,
      "unsupported_media_type",
    ],
  ])("rejects %s before creating the room", async (_label, headers, status, code) => {
    const response = await POST(
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        headers,
      }),
    );

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code } });
    expect(createRoom).not.toHaveBeenCalled();
  });
});
