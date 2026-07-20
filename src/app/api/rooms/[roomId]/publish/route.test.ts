import { beforeEach, describe, expect, it, vi } from "vitest";

const { authorizeMenuHost, publishRoom, MenuReviewError } = vi.hoisted(() => ({
  authorizeMenuHost: vi.fn(),
  publishRoom: vi.fn(),
  MenuReviewError: class MenuReviewError extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
}));

vi.mock("@/features/menu/server/review", () => ({
  authorizeMenuHost,
  publishRoom,
  MenuReviewError,
}));

import { POST } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const authorization = { roomId: ROOM_ID, hostId: "host-id" };

function context(roomId = ROOM_ID) {
  return { params: Promise.resolve({ roomId }) };
}

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/publish`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "localhost",
      origin: "http://localhost",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/rooms/:roomId/publish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeMenuHost.mockResolvedValue(authorization);
  });

  it("returns the one-time token and canonical snapshot", async () => {
    const result = {
      inviteToken: "0123456789abcdef0123456789abcdef",
      snapshot: {
        roomId: ROOM_ID,
        version: 8,
        status: "open",
        categories: [],
      },
    };
    publishRoom.mockResolvedValue(result);

    const response = await POST(request({ expectedVersion: 8 }), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(result);
    expect(publishRoom).toHaveBeenCalledWith(
      { roomId: ROOM_ID, expectedVersion: 8 },
      authorization,
    );
  });

  it("does not accept client-provided token, status, room, or host fields", async () => {
    const response = await POST(
      request({
        expectedVersion: 8,
        inviteToken: "chosen-token",
        status: "open",
        roomId: ROOM_ID,
        hostUserId: "host-id",
      }),
      context(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_publish_request" },
    });
    expect(publishRoom).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthorized", 401, "unauthorized"],
    ["not_found", 404, "room_not_found"],
    ["stale_version", 409, "stale_version"],
    ["not_reviewing", 409, "room_not_reviewing"],
    ["invalid_menu", 422, "invalid_menu"],
  ])("maps %s without exposing server details", async (code, status, responseCode) => {
    publishRoom.mockRejectedValue(new MenuReviewError(code));

    const response = await POST(request({ expectedVersion: 8 }), context());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({
      error: { code: responseCode },
    });
  });

  it("never returns another token for duplicate publication", async () => {
    publishRoom.mockRejectedValue(new MenuReviewError("not_reviewing"));

    const response = await POST(request({ expectedVersion: 8 }), context());

    expect(response.status).toBe(409);
    expect(JSON.stringify(await response.json())).not.toContain("token");
  });

  it.each([
    [{ origin: "https://evil.test" }, 403, "cross_origin_request"],
    [{ "content-type": "text/plain" }, 415, "unsupported_media_type"],
    [{ "content-length": "4097" }, 413, "payload_too_large"],
  ])("rejects unsafe publish metadata", async (headers, status, code) => {
    const response = await POST(request({ expectedVersion: 8 }, headers), context());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code } });
    expect(authorizeMenuHost).not.toHaveBeenCalled();
    expect(publishRoom).not.toHaveBeenCalled();
  });
});
