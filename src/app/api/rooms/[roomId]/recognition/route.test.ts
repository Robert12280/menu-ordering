import { beforeEach, describe, expect, it, vi } from "vitest";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

const mocks = vi.hoisted(() => {
  class RecognitionProgressError extends Error {
    constructor(readonly code: "unauthorized" | "not_found" | "query_failed") {
      super(code);
    }
  }
  return {
    loadRecognitionProgress: vi.fn(),
    RecognitionProgressError,
  };
});

vi.mock("@/features/menu/server/recognition-progress", () => mocks);

import { GET } from "./route";

describe("GET /api/rooms/:roomId/recognition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the host recognition progress", async () => {
    const progress = {
      roomId: ROOM_ID,
      roomStatus: "recognizing",
      pages: [],
      allTerminal: false,
      reviewReady: false,
    };
    mocks.loadRecognitionProgress.mockResolvedValue(progress);

    const response = await GET(new Request("http://local.test"), {
      params: Promise.resolve({ roomId: ROOM_ID }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(progress);
  });

  it("returns fixed safe errors for invalid, unauthorized, and hidden rooms", async () => {
    const invalid = await GET(new Request("http://local.test"), {
      params: Promise.resolve({ roomId: "not-a-uuid" }),
    });
    expect(invalid.status).toBe(404);

    mocks.loadRecognitionProgress.mockRejectedValueOnce(
      new mocks.RecognitionProgressError("unauthorized"),
    );
    const unauthorized = await GET(new Request("http://local.test"), {
      params: Promise.resolve({ roomId: ROOM_ID }),
    });
    expect(unauthorized.status).toBe(404);
    await expect(unauthorized.json()).resolves.toEqual({
      error: { code: "room_not_found" },
    });

    mocks.loadRecognitionProgress.mockRejectedValueOnce(
      new mocks.RecognitionProgressError("not_found"),
    );
    const hidden = await GET(new Request("http://local.test"), {
      params: Promise.resolve({ roomId: ROOM_ID }),
    });
    expect(hidden.status).toBe(404);
    await expect(hidden.json()).resolves.toEqual({
      error: { code: "room_not_found" },
    });

    mocks.loadRecognitionProgress.mockRejectedValueOnce(
      new mocks.RecognitionProgressError("query_failed"),
    );
    const failed = await GET(new Request("http://local.test"), {
      params: Promise.resolve({ roomId: ROOM_ID }),
    });
    expect(failed.status).toBe(500);
    await expect(failed.json()).resolves.toEqual({
      error: { code: "recognition_progress_failed" },
    });
  });
});
