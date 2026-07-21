import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getRoomSnapshot, markRoomNoticeRead, notFound } = vi.hoisted(() => ({
  getRoomSnapshot: vi.fn(),
  markRoomNoticeRead: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));

vi.mock("@/features/rooms/server/snapshot", () => ({
  getRoomSnapshot,
  markRoomNoticeRead,
  RoomSnapshotError: class RoomSnapshotError extends Error {},
}));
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
});
