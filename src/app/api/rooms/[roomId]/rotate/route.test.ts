import { beforeEach, describe, expect, it, vi } from "vitest";

const { authorizeMenuHost, rotateRoomInvite, MenuReviewError } = vi.hoisted(
  () => ({
    authorizeMenuHost: vi.fn(),
    rotateRoomInvite: vi.fn(),
    MenuReviewError: class MenuReviewError extends Error {
      constructor(public readonly code: string) {
        super(code);
      }
    },
  }),
);

vi.mock("@/features/menu/server/review", () => ({
  authorizeMenuHost,
  rotateRoomInvite,
  MenuReviewError,
}));

import { POST } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const authorization = { roomId: ROOM_ID, hostId: "host-id" };

function context() {
  return { params: Promise.resolve({ roomId: ROOM_ID }) };
}

function request(headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/rotate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "localhost",
      origin: "http://localhost",
      ...headers,
    },
    body: "{}",
  });
}

describe("POST /api/rooms/:roomId/rotate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeMenuHost.mockResolvedValue(authorization);
  });

  it("returns a replacement raw token through the same-origin host route", async () => {
    rotateRoomInvite.mockResolvedValue({
      inviteToken: "fedcba9876543210fedcba9876543210",
    });

    const response = await POST(request(), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      inviteToken: "fedcba9876543210fedcba9876543210",
    });
    expect(rotateRoomInvite).toHaveBeenCalledWith(authorization);
  });

  it("rejects cross-origin rotation before authorization", async () => {
    const response = await POST(
      request({ origin: "https://evil.test" }),
      context(),
    );

    expect(response.status).toBe(403);
    expect(authorizeMenuHost).not.toHaveBeenCalled();
    expect(rotateRoomInvite).not.toHaveBeenCalled();
  });

  it("returns fixed 401 and 404 access errors", async () => {
    authorizeMenuHost.mockRejectedValueOnce(
      new MenuReviewError("unauthorized"),
    );
    let response = await POST(request(), context());
    expect(response.status).toBe(401);

    authorizeMenuHost.mockRejectedValueOnce(new MenuReviewError("not_found"));
    response = await POST(request(), context());
    expect(response.status).toBe(404);
  });
});
