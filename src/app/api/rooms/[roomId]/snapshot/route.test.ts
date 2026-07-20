import { beforeEach, describe, expect, it, vi } from "vitest";

const { getRoomSnapshot, RoomSnapshotError } = vi.hoisted(() => {
  class MockRoomSnapshotError extends Error {
    constructor(readonly code: string) {
      super(code);
      this.name = "RoomSnapshotError";
    }
  }
  return { getRoomSnapshot: vi.fn(), RoomSnapshotError: MockRoomSnapshotError };
});

vi.mock("@/features/rooms/server/snapshot", () => ({
  getRoomSnapshot,
  RoomSnapshotError,
}));

import { GET } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

function context(roomId = ROOM_ID) {
  return { params: Promise.resolve({ roomId }) };
}

describe("GET /api/rooms/:roomId/snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRoomSnapshot.mockResolvedValue({ roomId: ROOM_ID, categories: [] });
  });

  it("returns a member snapshot without allowing shared caches", async () => {
    const response = await GET(new Request("http://localhost"), context());

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      roomId: ROOM_ID,
      categories: [],
    });
    expect(getRoomSnapshot).toHaveBeenCalledWith(ROOM_ID);
  });

  it.each([
    ["unauthorized", 401, "unauthorized"],
    ["forbidden", 403, "room_membership_required"],
    ["expired", 410, "room_expired"],
  ])("maps %s to the fixed member access response", async (errorCode, status, code) => {
    getRoomSnapshot.mockRejectedValue(new RoomSnapshotError(errorCode));

    const response = await GET(new Request("http://localhost"), context());

    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ error: { code } });
  });
});
