import { beforeEach, describe, expect, it, vi } from "vitest";

const { createUserScopedSupabaseClient } = vi.hoisted(() => ({
  createUserScopedSupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createUserScopedSupabaseClient,
}));

import {
  getRoomSnapshot,
  markRoomNoticeRead,
  RoomSnapshotError,
} from "./snapshot";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";

function rpcSnapshot(status: "open" | "expired" = "open") {
  return {
    schemaVersion: 1,
    room: {
      id: ROOM_ID,
      status,
      currency: "TWD",
      version: 7,
      menuVersion: 3,
      lockedAt: null,
      expiresAt: "2026-07-21T00:00:00.000Z",
      inviteTokenHash: "must-not-escape",
      hostUserId: "must-not-escape",
    },
    menu: {
      schemaVersion: 1,
      roomId: ROOM_ID,
      version: 3,
      status: "open",
      categories: [
        {
          id: "30000000-0000-4000-8000-000000000003",
          name: "後面的分類",
          position: 2,
          items: [
            {
              id: "40000000-0000-4000-8000-000000000004",
              name: "後面的品項",
              description: null,
              basePriceTwd: 80,
              position: 2,
              optionGroups: [
                {
                  id: "a1000000-0000-4000-8000-00000000000a",
                  name: "前面的群組",
                  minSelect: 0,
                  maxSelect: 1,
                  position: 0,
                  options: [],
                },
                {
                  id: "50000000-0000-4000-8000-000000000005",
                  name: "加料",
                  minSelect: 0,
                  maxSelect: 1,
                  position: 1,
                  options: [
                    {
                      id: "60000000-0000-4000-8000-000000000006",
                      name: "珍珠",
                      priceDeltaTwd: 10,
                      position: 1,
                    },
                    {
                      id: "70000000-0000-4000-8000-000000000007",
                      name: "椰果",
                      priceDeltaTwd: 5,
                      position: 0,
                    },
                  ],
                },
              ],
            },
            {
              id: "80000000-0000-4000-8000-000000000008",
              name: "前面的品項",
              description: "冷飲",
              basePriceTwd: 60,
              position: 0,
              optionGroups: [],
            },
          ],
        },
        {
          id: "90000000-0000-4000-8000-000000000009",
          name: "前面的分類",
          position: 0,
          items: [],
        },
      ],
    },
    currentParticipantId: PARTICIPANT_ID,
    participants: [
      {
        id: PARTICIPANT_ID,
        nickname: "小美",
        role: "guest",
        createdAt: "2026-07-20T00:00:00.000Z",
        userId: "must-not-escape",
      },
      {
        id: "a0000000-0000-4000-8000-00000000000a",
        nickname: "主揪",
        role: "host",
        createdAt: "2026-07-19T00:00:00.000Z",
        nicknameKey: "must-not-escape",
      },
    ],
    orderLines: [
      {
        id: "b0000000-0000-4000-8000-00000000000b",
        participantId: PARTICIPANT_ID,
        itemId: "40000000-0000-4000-8000-000000000004",
        optionSignature: "must-not-escape",
        quantity: 2,
        unitPriceTwd: 90,
        version: 4,
        updatedAt: "2026-07-20T00:01:00.000Z",
        options: [
          {
            optionGroupId: "50000000-0000-4000-8000-000000000005",
            optionId: "60000000-0000-4000-8000-000000000006",
          },
        ],
      },
    ],
    notices: [
      {
        id: "c0000000-0000-4000-8000-00000000000c",
        type: "price_changed",
        affectedParticipantId: PARTICIPANT_ID,
        payload: {
          message: "奶茶已調價",
          itemId: "40000000-0000-4000-8000-000000000004",
          itemName: "奶茶",
          orderLineId: "b0000000-0000-4000-8000-00000000000b",
          previousUnitPriceTwd: 80,
          unitPriceTwd: 90,
        },
        createdAt: "2026-07-20T00:02:00.000Z",
        readAt: null,
        processingToken: "must-not-escape",
      },
    ],
    recognitionJobs: [{ storagePath: "must-not-escape" }],
  };
}

describe("getRoomSnapshot", () => {
  const getUser = vi.fn();
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "auth-user" } }, error: null });
    rpc.mockResolvedValue({ data: rpcSnapshot(), error: null });
    createUserScopedSupabaseClient.mockResolvedValue({ auth: { getUser }, rpc });
  });

  it("validates, strips, and orders the recoverable member snapshot", async () => {
    await expect(getRoomSnapshot(ROOM_ID)).resolves.toEqual({
      schemaVersion: 1,
      roomId: ROOM_ID,
      version: 7,
      status: "open",
      currentParticipantId: PARTICIPANT_ID,
      categories: [
        {
          id: "90000000-0000-4000-8000-000000000009",
          name: "前面的分類",
          position: 0,
          items: [],
        },
        {
          id: "30000000-0000-4000-8000-000000000003",
          name: "後面的分類",
          position: 2,
          items: [
            {
              id: "80000000-0000-4000-8000-000000000008",
              name: "前面的品項",
              description: "冷飲",
              basePriceTwd: 60,
              position: 0,
              optionGroups: [],
            },
            {
              id: "40000000-0000-4000-8000-000000000004",
              name: "後面的品項",
              description: null,
              basePriceTwd: 80,
              position: 2,
              optionGroups: [
                {
                  id: "a1000000-0000-4000-8000-00000000000a",
                  name: "前面的群組",
                  minSelect: 0,
                  maxSelect: 1,
                  position: 0,
                  options: [],
                },
                {
                  id: "50000000-0000-4000-8000-000000000005",
                  name: "加料",
                  minSelect: 0,
                  maxSelect: 1,
                  position: 1,
                  options: [
                    {
                      id: "70000000-0000-4000-8000-000000000007",
                      name: "椰果",
                      priceDeltaTwd: 5,
                      position: 0,
                    },
                    {
                      id: "60000000-0000-4000-8000-000000000006",
                      name: "珍珠",
                      priceDeltaTwd: 10,
                      position: 1,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      members: [
        { id: PARTICIPANT_ID, nickname: "小美", role: "guest", online: false },
        {
          id: "a0000000-0000-4000-8000-00000000000a",
          nickname: "主揪",
          role: "host",
          online: false,
        },
      ],
      orderLines: [
        {
          id: "b0000000-0000-4000-8000-00000000000b",
          participantId: PARTICIPANT_ID,
          itemId: "40000000-0000-4000-8000-000000000004",
          selectedOptions: [
            {
              groupId: "50000000-0000-4000-8000-000000000005",
              optionId: "60000000-0000-4000-8000-000000000006",
            },
          ],
          quantity: 2,
          unitPriceTwd: 90,
          version: 4,
        },
      ],
      notices: [
        {
          id: "c0000000-0000-4000-8000-00000000000c",
          kind: "price_changed",
          message: "奶茶已調價",
          affectedParticipantId: PARTICIPANT_ID,
          itemId: "40000000-0000-4000-8000-000000000004",
          itemName: "奶茶",
          orderLineId: "b0000000-0000-4000-8000-00000000000b",
          previousUnitPriceTwd: 80,
          unitPriceTwd: 90,
          createdAt: "2026-07-20T00:02:00.000Z",
          readAt: null,
        },
      ],
    });
    expect(rpc).toHaveBeenCalledWith("room_snapshot", { p_room_id: ROOM_ID });
  });

  it.each([
    [
      { data: { user: null }, error: { message: "missing session" } },
      null,
      "unauthorized",
    ],
    [
      { data: { user: { id: "auth-user" } }, error: null },
      { code: "P2001", message: "room membership required" },
      "forbidden",
    ],
    [
      { data: { user: { id: "auth-user" } }, error: null },
      { code: "P2006", message: "room not found" },
      "not_found",
    ],
  ] as const)("maps trusted access failures to %s", async (auth, rpcError, code) => {
    getUser.mockResolvedValue(auth);
    rpc.mockResolvedValue({ data: null, error: rpcError });

    await expect(getRoomSnapshot(ROOM_ID)).rejects.toEqual(
      new RoomSnapshotError(code),
    );
  });

  it("rejects an expired room before requiring its deleted menu payload", async () => {
    rpc.mockResolvedValue({
      data: { ...rpcSnapshot("expired"), menu: null },
      error: null,
    });

    await expect(getRoomSnapshot(ROOM_ID)).rejects.toEqual(
      new RoomSnapshotError("expired"),
    );
  });

  it("rejects an RPC payload that does not satisfy the public snapshot schema", async () => {
    rpc.mockResolvedValue({
      data: { ...rpcSnapshot(), room: { id: ROOM_ID } },
      error: null,
    });

    await expect(getRoomSnapshot(ROOM_ID)).rejects.toEqual(
      new RoomSnapshotError("invalid_snapshot"),
    );
  });

  it("rejects an RPC payload with an order quantity above 99", async () => {
    const data = rpcSnapshot();
    data.orderLines[0].quantity = 100;
    rpc.mockResolvedValue({ data, error: null });

    await expect(getRoomSnapshot(ROOM_ID)).rejects.toEqual(
      new RoomSnapshotError("invalid_snapshot"),
    );
  });

  it("marks one participant notice read through the scoped RPC without deleting it", async () => {
    rpc.mockResolvedValue({
      data: {
        outcome: "read",
        noticeId: "c0000000-0000-4000-8000-00000000000c",
        readAt: "2026-07-20T00:03:00.000Z",
      },
      error: null,
    });

    await expect(
      markRoomNoticeRead({
        roomId: ROOM_ID,
        noticeId: "c0000000-0000-4000-8000-00000000000c",
      }),
    ).resolves.toEqual({ readAt: "2026-07-20T00:03:00.000Z" });
    expect(rpc).toHaveBeenCalledWith("mark_room_notice_read", {
      p_room_id: ROOM_ID,
      p_notice_id: "c0000000-0000-4000-8000-00000000000c",
    });
  });
});
