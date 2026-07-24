import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  getRoomSnapshot,
  lockRoom,
  markRoomNoticeRead,
  notFound,
  RoomSnapshotError,
} = vi.hoisted(() => {
  class MockRoomSnapshotError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    getRoomSnapshot: vi.fn(),
    lockRoom: vi.fn(),
    markRoomNoticeRead: vi.fn(),
    notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
    RoomSnapshotError: MockRoomSnapshotError,
  };
});

vi.mock("@/features/rooms/server/snapshot", () => ({
  getRoomSnapshot,
  markRoomNoticeRead,
  RoomSnapshotError,
}));
vi.mock("@/features/orders/server/lock-room", () => ({ lockRoom }));
vi.mock("next/navigation", () => ({ notFound }));

import RoomPage from "./page";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

describe("RoomPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRoomSnapshot.mockResolvedValue({
      schemaVersion: 1,
      roomId: ROOM_ID,
      version: 1,
      status: "open",
      currentParticipantId: "20000000-0000-4000-8000-000000000002",
      categories: [],
      members: [{ id: "20000000-0000-4000-8000-000000000002", nickname: "小美", role: "guest", online: false }],
      orderLines: [],
      notices: [],
    });
  });

  afterEach(cleanup);

  it("loads one server snapshot and renders the usable ordering screen", async () => {
    render(await RoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }));
    expect(getRoomSnapshot).toHaveBeenCalledOnce();
    expect(getRoomSnapshot).toHaveBeenCalledWith(ROOM_ID);
    expect(screen.getByRole("heading", { name: "點餐房" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "菜單" })).toBeVisible();
    expect(screen.getByText("小美（你）")).toBeVisible();
  });

  it("returns the atomic lock snapshot to the ordering client", async () => {
    const page = await RoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) });
    const initialSnapshot = await getRoomSnapshot.mock.results[0]?.value;
    const lockedSnapshot = {
      ...initialSnapshot,
      version: 2,
      status: "locked",
      lockedAt: "2026-07-22T01:00:00.000Z",
      expiresAt: "2026-07-23T01:00:00.000Z",
    };
    lockRoom.mockResolvedValue(lockedSnapshot);
    const orderTabs = (page as ReactElement<{
      children: ReactElement<{
        lockRoom: (expectedVersion: number) => Promise<typeof lockedSnapshot>;
      }>;
    }>).props.children;

    await expect(orderTabs.props.lockRoom(1)).resolves.toBe(lockedSnapshot);
    expect(lockRoom).toHaveBeenCalledWith({ roomId: ROOM_ID, expectedVersion: 1 });
  });

  it("renders a dedicated expired state without room contents", async () => {
    getRoomSnapshot.mockRejectedValue(new RoomSnapshotError("expired"));

    render(await RoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }));

    expect(screen.getByRole("heading", { name: "房間已過期" })).toBeVisible();
    expect(
      screen.getByText(/菜單、成員與點餐資料已進入清理流程/u),
    ).toBeVisible();
    expect(screen.queryByText("小美")).toBeNull();
    expect(notFound).not.toHaveBeenCalled();
  });
});
