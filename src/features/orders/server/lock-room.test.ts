import { beforeEach, describe, expect, it, vi } from "vitest";

const { createUserScopedSupabaseClient } = vi.hoisted(() => ({
  createUserScopedSupabaseClient: vi.fn(),
}));
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => ({ createUserScopedSupabaseClient }));
vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));

import { LockRoomError, lockRoom } from "./lock-room";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const HOST_ID = "20000000-0000-4000-8000-000000000002";
const ITEM_ID = "30000000-0000-4000-8000-000000000003";
const LINE_ID = "40000000-0000-4000-8000-000000000004";

const finalSnapshot = {
  schemaVersion: 1,
  room: {
    id: ROOM_ID,
    status: "locked",
    currency: "TWD",
    version: 8,
    menuVersion: 3,
    lockedAt: "2026-07-22T01:00:00.000Z",
    expiresAt: "2026-07-23T01:00:00.000Z",
  },
  menu: {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version: 3,
    status: "locked",
    categories: [
      {
        id: "50000000-0000-4000-8000-000000000005",
        name: "主食",
        position: 0,
        items: [
          {
            id: ITEM_ID,
            name: "雞肉飯",
            description: null,
            basePriceTwd: 70,
            position: 0,
            optionGroups: [],
          },
        ],
      },
    ],
  },
  currentParticipantId: HOST_ID,
  participants: [
    {
      id: HOST_ID,
      nickname: "主揪",
      role: "host",
      createdAt: "2026-07-22T00:00:00.000Z",
    },
  ],
  orderLines: [
    {
      id: LINE_ID,
      participantId: HOST_ID,
      itemId: ITEM_ID,
      quantity: 2,
      unitPriceTwd: 70,
      version: 1,
      options: [],
    },
  ],
  notices: [],
};

describe("lockRoom", () => {
  const getUser = vi.fn();
  const rpc = vi.fn();
  const broadcast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "host-user" } }, error: null });
    rpc.mockResolvedValue({ data: finalSnapshot, error: null });
    broadcast.mockResolvedValue(undefined);
    createUserScopedSupabaseClient.mockResolvedValue({ auth: { getUser }, rpc });
  });

  it("returns the validated final snapshot from the one atomic lock RPC", async () => {
    const result = await lockRoom(
      { roomId: ROOM_ID, expectedVersion: 7 },
      { broadcast },
    );

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("lock_room", {
      p_room_id: ROOM_ID,
      p_expected_version: 7,
    });
    expect(result).toMatchObject({
      roomId: ROOM_ID,
      status: "locked",
      version: 8,
      lockedAt: "2026-07-22T01:00:00.000Z",
      expiresAt: "2026-07-23T01:00:00.000Z",
      currentParticipantId: HOST_ID,
      orderLines: [{ id: LINE_ID, quantity: 2, unitPriceTwd: 70 }],
    });
    expect(broadcast).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      version: 8,
      entity: "room",
      action: "locked",
    });
  });

  it.each([
    ["P2008", "forbidden"],
    ["P2002", "locked"],
    ["P2003", "stale_version"],
    ["P2006", "not_found"],
  ] as const)("maps RPC %s without exposing database details", async (rpcCode, code) => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: rpcCode, message: "private database detail" },
    });

    await expect(
      lockRoom({ roomId: ROOM_ID, expectedVersion: 7 }),
    ).rejects.toEqual(new LockRoomError(code));
    expect(safeLogger.error).toHaveBeenCalledWith("lock_room_failed", {
      roomId: ROOM_ID,
      errorCode: code,
      status: "failed",
    });
  });

  it("rejects an unauthenticated caller before attempting to lock", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(
      lockRoom({ roomId: ROOM_ID, expectedVersion: 7 }),
    ).rejects.toEqual(new LockRoomError("unauthorized"));
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a non-final or malformed lock response", async () => {
    rpc.mockResolvedValue({
      data: { ...finalSnapshot, room: { ...finalSnapshot.room, status: "open" } },
      error: null,
    });

    await expect(
      lockRoom({ roomId: ROOM_ID, expectedVersion: 7 }),
    ).rejects.toEqual(new LockRoomError("invalid_snapshot"));
    expect(safeLogger.error).toHaveBeenCalledWith("lock_room_invalid_snapshot", {
      roomId: ROOM_ID,
      errorCode: "invalid_snapshot",
      status: "failed",
    });
  });
});
