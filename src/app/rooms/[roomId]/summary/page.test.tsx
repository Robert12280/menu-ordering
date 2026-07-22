import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getRoomSnapshot, notFound } = vi.hoisted(() => ({
  getRoomSnapshot: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/features/rooms/server/snapshot", () => ({
  getRoomSnapshot,
  RoomSnapshotError: class RoomSnapshotError extends Error {},
}));
vi.mock("next/navigation", () => ({ notFound }));

import SummaryPage from "./page";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

function snapshot(status: "open" | "locked" = "locked") {
  return {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version: 4,
    status,
    currentParticipantId: "20000000-0000-4000-8000-000000000002",
    categories: [],
    members: [],
    orderLines: [],
    notices: [],
  };
}

describe("SummaryPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRoomSnapshot.mockResolvedValue(snapshot());
  });
  afterEach(cleanup);

  it("renders both final summary views from the persisted locked snapshot", async () => {
    render(await SummaryPage({ params: Promise.resolve({ roomId: ROOM_ID }) }));

    expect(getRoomSnapshot).toHaveBeenCalledWith(ROOM_ID);
    expect(screen.getByRole("heading", { name: "點餐結算" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "依品項" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "依參與者" })).toBeVisible();
  });

  it("does not expose a summary while the room is still open", async () => {
    getRoomSnapshot.mockResolvedValue(snapshot("open"));

    await expect(
      SummaryPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });
});
