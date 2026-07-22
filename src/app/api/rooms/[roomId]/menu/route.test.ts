import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  authorizeMenuHost,
  loadMenuReview,
  saveMenuDraft,
  MenuReviewError,
} = vi.hoisted(() => ({
  authorizeMenuHost: vi.fn(),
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

const { broadcastRoomCorrection, correctOpenMenu, CorrectOpenMenuError } =
  vi.hoisted(() => ({
    broadcastRoomCorrection: vi.fn(),
    correctOpenMenu: vi.fn(),
    CorrectOpenMenuError: class CorrectOpenMenuError extends Error {
      readonly status: number;
      constructor(
        public readonly code: string,
        public readonly impact?: unknown,
      ) {
        super(code);
        this.status = code === "confirmation_required" ? 409 : 500;
      }
    },
  }));

vi.mock("@/features/menu/server/review", () => ({
  authorizeMenuHost,
  loadMenuReview,
  saveMenuDraft,
  MenuReviewError,
}));
vi.mock("@/features/menu/server/correct-open-menu", () => ({
  broadcastRoomCorrection,
  correctOpenMenu,
  CorrectOpenMenuError,
}));

import { GET, PATCH, PUT } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const CATEGORY_ID = "20000000-0000-4000-8000-000000000002";
const authorization = { roomId: ROOM_ID, hostId: "host-id" };

function context(roomId = ROOM_ID) {
  return { params: Promise.resolve({ roomId }) };
}

function request(
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/menu`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      host: "localhost",
      origin: "http://localhost",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

const draft = { version: 3, categories: [], warnings: [] };

describe("/api/rooms/:roomId/menu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeMenuHost.mockResolvedValue(authorization);
  });

  it("loads only the host review payload", async () => {
    loadMenuReview.mockResolvedValue({
      draft,
      imageUrls: ["https://signed.test/menu-image"],
      roomStatus: "reviewing",
    });

    const response = await GET(new Request("http://localhost"), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      draft,
      imageUrls: ["https://signed.test/menu-image"],
      roomStatus: "reviewing",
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
    expect(saveMenuDraft).toHaveBeenCalledWith(
      { roomId: ROOM_ID, ...body },
      authorization,
    );
  });

  it("corrects an open menu through PATCH with server-authorized host identity", async () => {
    const body = {
      expectedVersion: 3,
      categories: [{ id: CATEGORY_ID, name: "飲料", items: [] }],
      confirmAffectedLineIds: [],
    };
    const result = {
      outcome: "corrected",
      roomVersion: 5,
      draft: { ...draft, version: 4 },
      impact: { affectedLines: [] },
    };
    correctOpenMenu.mockResolvedValue(result);

    const response = await PATCH(request(body), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(result);
    expect(correctOpenMenu).toHaveBeenCalledWith(
      {
        roomId: ROOM_ID,
        hostId: authorization.hostId,
        ...body,
      },
      { broadcast: broadcastRoomCorrection },
    );
  });

  it("returns a 409 with fresh impact when destructive confirmation mismatches", async () => {
    const impact = {
      affectedLines: [
        {
          lineId: "40000000-0000-4000-8000-000000000004",
          itemName: "牛肉麵",
          kind: "order_cancelled",
        },
      ],
    };
    correctOpenMenu.mockRejectedValue(
      new CorrectOpenMenuError("confirmation_required", impact),
    );

    const response = await PATCH(
      request({
        expectedVersion: 3,
        categories: [],
        confirmAffectedLineIds: [],
      }),
      context(),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: { code: "confirmation_required" },
      impact,
    });
  });

  it("compares Origin with the public Host instead of the internal listener URL", async () => {
    saveMenuDraft.mockResolvedValue({ ...draft, version: 4 });
    const response = await PUT(
      new Request(
        `http://0.0.0.0:3000/api/rooms/${ROOM_ID}/menu`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            host: "127.0.0.1:3000",
            origin: "http://127.0.0.1:3000",
          },
          body: JSON.stringify({
            expectedVersion: 3,
            categories: [],
            resolvedWarnings: [],
          }),
        },
      ),
      context(),
    );

    expect(response.status).toBe(200);
    expect(saveMenuDraft).toHaveBeenCalled();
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

  it.each([
    [{ origin: "https://evil.test" }, 403, "cross_origin_request"],
    [{ origin: "" }, 403, "cross_origin_request"],
    [{ "content-type": "text/plain" }, 415, "unsupported_media_type"],
  ])(
    "rejects unsafe mutation metadata before authentication",
    async (headers, status, code) => {
      const response = await PUT(
        request(
          { expectedVersion: 3, categories: [], resolvedWarnings: [] },
          headers,
        ),
        context(),
      );

      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toEqual({ error: { code } });
      expect(authorizeMenuHost).not.toHaveBeenCalled();
      expect(saveMenuDraft).not.toHaveBeenCalled();
    },
  );

  it("rejects a declared giant body before auth or body parsing", async () => {
    const giant = request(
      { expectedVersion: 3, categories: [], resolvedWarnings: [] },
      { "content-length": String(1_048_577) },
    );
    const readBody = vi.spyOn(giant.body!, "getReader");

    const response = await PUT(giant, context());

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: { code: "payload_too_large" },
    });
    expect(authorizeMenuHost).not.toHaveBeenCalled();
    expect(readBody).not.toHaveBeenCalled();
  });

  it("authenticates a plausible request before reading its body", async () => {
    authorizeMenuHost.mockRejectedValue(new MenuReviewError("unauthorized"));
    const candidate = request({
      expectedVersion: 3,
      categories: [],
      resolvedWarnings: [],
    });
    const readBody = vi.spyOn(candidate.body!, "getReader");

    const response = await PUT(candidate, context());

    expect(response.status).toBe(401);
    expect(readBody).not.toHaveBeenCalled();
    expect(saveMenuDraft).not.toHaveBeenCalled();
  });

  it("rejects actual UTF-8 bytes over one MiB after host authorization", async () => {
    const candidate = new Request(
      `http://localhost/api/rooms/${ROOM_ID}/menu`,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          host: "localhost",
          origin: "http://localhost",
        },
        body: JSON.stringify({ note: "菜".repeat(350_000) }),
      },
    );

    const response = await PUT(candidate, context());

    expect(response.status).toBe(413);
    expect(authorizeMenuHost).toHaveBeenCalledWith(ROOM_ID);
    expect(saveMenuDraft).not.toHaveBeenCalled();
  });

  it("rejects drafts over the aggregate node cap", async () => {
    const response = await PUT(
      request({
        expectedVersion: 3,
        categories: Array.from({ length: 5_001 }, (_, index) => ({
          id: `${String(index).padStart(8, "0")}-0000-4000-8000-000000000001`,
          name: `分類 ${index}`,
          items: [],
        })),
        resolvedWarnings: [],
      }),
      context(),
    );

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: { code: "menu_too_large" },
    });
    expect(saveMenuDraft).not.toHaveBeenCalled();
  });
});
