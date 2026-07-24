import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class OwnedRoomAccessError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }

  return {
    getOwnedRoom: vi.fn(),
    loadRecognitionProgress: vi.fn(),
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    redirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT:${path}`);
    }),
    OwnedRoomAccessError,
  };
});

vi.mock("@/features/rooms/server/owned-rooms", () => ({
  getOwnedRoom: mocks.getOwnedRoom,
  OwnedRoomAccessError: mocks.OwnedRoomAccessError,
}));
vi.mock("@/features/menu/server/recognition-progress", () => ({
  loadRecognitionProgress: mocks.loadRecognitionProgress,
}));
vi.mock("@/features/menu/ui/recognition-resume", () => ({
  RecognitionResume: () => <div>辨識恢復元件</div>,
}));
vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));

import ResumeRoomPage from "./page";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const room = {
  id: ROOM_ID,
  code: "ABC234",
  status: "recognizing",
  createdAt: "2026-07-24T01:00:00.000Z",
  lastActivityAt: "2026-07-24T03:00:00.000Z",
  expiresAt: "2999-07-25T03:00:00.000Z",
};

describe("ResumeRoomPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOwnedRoom.mockResolvedValue(room);
    mocks.loadRecognitionProgress.mockResolvedValue({
      roomId: ROOM_ID,
      roomStatus: "recognizing",
      pages: [],
      allTerminal: false,
      reviewReady: false,
    });
  });

  afterEach(cleanup);

  it.each(["draft", "recognizing"] as const)(
    "renders recovery progress for %s",
    async (status) => {
      mocks.getOwnedRoom.mockResolvedValue({ ...room, status });

      render(
        await ResumeRoomPage({
          params: Promise.resolve({ roomId: ROOM_ID }),
        }),
      );

      expect(screen.getByRole("heading", { name: "恢復房間 ABC234" }))
        .toBeVisible();
      expect(mocks.loadRecognitionProgress).toHaveBeenCalledWith(ROOM_ID);
    },
  );

  it.each([
    ["reviewing", `/rooms/${ROOM_ID}/review`],
    ["open", `/rooms/${ROOM_ID}`],
    ["locked", `/rooms/${ROOM_ID}`],
  ] as const)("redirects %s to %s", async (status, target) => {
    mocks.getOwnedRoom.mockResolvedValue({ ...room, status });

    await expect(
      ResumeRoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toThrow(`NEXT_REDIRECT:${target}`);
    expect(mocks.redirect).toHaveBeenCalledWith(target);
  });

  it.each([
    { status: "expired", expiresAt: room.expiresAt },
    { status: "recognizing", expiresAt: "2025-07-24T03:00:00.000Z" },
  ] as const)("renders expired for $status at $expiresAt", async (expiredRoom) => {
    mocks.getOwnedRoom.mockResolvedValue({ ...room, ...expiredRoom });

    render(
      await ResumeRoomPage({
        params: Promise.resolve({ roomId: ROOM_ID }),
      }),
    );

    expect(screen.getByRole("heading", { name: "房間已過期" })).toBeVisible();
    expect(mocks.loadRecognitionProgress).not.toHaveBeenCalled();
  });

  it("throws a controlled error for an invalid expiry time", async () => {
    mocks.getOwnedRoom.mockResolvedValue({ ...room, expiresAt: "not-a-date" });

    await expect(
      ResumeRoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toThrow("Invalid room expiration time");
    expect(mocks.loadRecognitionProgress).not.toHaveBeenCalled();
  });

  it("renders expired when recognition progress races to expired", async () => {
    mocks.loadRecognitionProgress.mockResolvedValue({
      roomId: ROOM_ID,
      roomStatus: "expired",
      pages: [],
      allTerminal: true,
      reviewReady: false,
    });

    render(
      await ResumeRoomPage({
        params: Promise.resolve({ roomId: ROOM_ID }),
      }),
    );

    expect(screen.getByRole("heading", { name: "房間已過期" })).toBeVisible();
  });

  it.each([
    ["reviewing", `/rooms/${ROOM_ID}/review`],
    ["open", `/rooms/${ROOM_ID}`],
    ["locked", `/rooms/${ROOM_ID}`],
  ] as const)("redirects when recognition progress races to %s", async (status, target) => {
    mocks.loadRecognitionProgress.mockResolvedValue({
      roomId: ROOM_ID,
      roomStatus: status,
      pages: [],
      allTerminal: true,
      reviewReady: true,
    });

    await expect(
      ResumeRoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toThrow(`NEXT_REDIRECT:${target}`);
    expect(mocks.redirect).toHaveBeenCalledWith(target);
  });

  it("uses not found for a missing or RLS-hidden room", async () => {
    mocks.getOwnedRoom.mockRejectedValue(
      new mocks.OwnedRoomAccessError("not_found"),
    );

    await expect(
      ResumeRoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it("does not hide an infrastructure query failure", async () => {
    mocks.getOwnedRoom.mockRejectedValue(
      new mocks.OwnedRoomAccessError("query_failed"),
    );

    await expect(
      ResumeRoomPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    ).rejects.toMatchObject({ code: "query_failed" });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
