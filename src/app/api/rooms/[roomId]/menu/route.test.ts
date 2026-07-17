import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  loadMenuReview,
  saveMenuDraft,
  MenuReviewError,
} = vi.hoisted(() => ({
  loadMenuReview: vi.fn(),
  saveMenuDraft: vi.fn(),
  MenuReviewError: class MenuReviewError extends Error {
    constructor(
      public readonly code: string,
      public readonly latestDraft?: unknown,
    ) {
      super(code);
    }
  },
}));

vi.mock("@/features/menu/server/review", () => ({
  loadMenuReview,
  saveMenuDraft,
  MenuReviewError,
}));

import { GET, PUT } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const CATEGORY_ID = "20000000-0000-4000-8000-000000000002";

function context(roomId = ROOM_ID) {
  return { params: Promise.resolve({ roomId }) };
}

function request(body: unknown) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/menu`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const draft = { version: 3, categories: [], warnings: [] };

describe("/api/rooms/:roomId/menu", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads only the host review payload", async () => {
    loadMenuReview.mockResolvedValue({
      draft,
      imageUrls: ["https://signed.test/menu-image"],
    });

    const response = await GET(new Request("http://localhost"), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      draft,
      imageUrls: ["https://signed.test/menu-image"],
    });
    expect(loadMenuReview).toHaveBeenCalledWith(ROOM_ID);
  });

  it.each([
    ["unauthorized", 401, "unauthorized"],
    ["not_found", 404, "room_not_found"],
  ])("maps %s to a fixed response", async (code, status, responseCode) => {
    loadMenuReview.mockRejectedValue(new MenuReviewError(code));

    const response = await GET(new Request("http://localhost"), context());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({
      error: { code: responseCode },
    });
  });

  it("accepts only version, complete categories, and warning references", async () => {
    const body = {
      expectedVersion: 3,
      categories: [{ id: CATEGORY_ID, name: "飲料", items: [] }],
      resolvedWarnings: [
        {
          jobId: "30000000-0000-4000-8000-000000000003",
          index: 0,
        },
      ],
    };
    saveMenuDraft.mockResolvedValue({ ...draft, version: 4 });

    const response = await PUT(request(body), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      draft: { ...draft, version: 4 },
    });
    expect(saveMenuDraft).toHaveBeenCalledWith({ roomId: ROOM_ID, ...body });
  });

  it("rejects client-controlled room, host, status, and version aliases", async () => {
    const response = await PUT(
      request({
        expectedVersion: 3,
        categories: [],
        resolvedWarnings: [],
        roomId: ROOM_ID,
        hostUserId: "host-secret",
        status: "open",
        version: 99,
      }),
      context(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_menu_draft" },
    });
    expect(saveMenuDraft).not.toHaveBeenCalled();
  });

  it("returns the locked latest snapshot on a stale version", async () => {
    const latestDraft = { ...draft, version: 9 };
    saveMenuDraft.mockRejectedValue(
      new MenuReviewError("stale_version", latestDraft),
    );

    const response = await PUT(
      request({
        expectedVersion: 3,
        categories: [],
        resolvedWarnings: [],
      }),
      context(),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: { code: "stale_version" },
      draft: latestDraft,
    });
  });
});
