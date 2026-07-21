import { beforeEach, describe, expect, it, vi } from "vitest";

const { saveOrderLine, OrderMutationError } = vi.hoisted(() => ({
  saveOrderLine: vi.fn(),
  OrderMutationError: class OrderMutationError extends Error {
    constructor(public readonly code: string, public readonly latestLine?: unknown) {
      super(code);
    }
  },
}));

vi.mock("@/features/orders/server/orders", () => ({ saveOrderLine, OrderMutationError }));

import { POST } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const body = {
  mutationId: "20000000-0000-4000-8000-000000000002",
  itemId: "30000000-0000-4000-8000-000000000003",
  selectedOptions: [{ groupId: "40000000-0000-4000-8000-000000000004", optionId: "50000000-0000-4000-8000-000000000005" }],
  quantity: 1,
  expectedVersion: 0,
};

function context(roomId = ROOM_ID) {
  return { params: Promise.resolve({ roomId }) };
}

function request(value: unknown = body, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/orders`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", ...headers },
    body: JSON.stringify(value),
  });
}

describe("POST /api/rooms/:roomId/orders", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the trusted saved line", async () => {
    const line = { id: "60000000-0000-4000-8000-000000000006", participantId: "70000000-0000-4000-8000-000000000007" };
    saveOrderLine.mockResolvedValue(line);

    const response = await POST(request(), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ line });
    expect(saveOrderLine).toHaveBeenCalledWith({ roomId: ROOM_ID, ...body });
  });

  it("preserves a null expected version for a new line", async () => {
    saveOrderLine.mockResolvedValue({ id: "60000000-0000-4000-8000-000000000006" });

    const response = await POST(request({ ...body, expectedVersion: null }), context());

    expect(response.status).toBe(200);
    expect(saveOrderLine).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      ...body,
      expectedVersion: null,
    });
  });

  it("rejects fields the client must not control", async () => {
    const response = await POST(request({ ...body, participantId: "forged", unitPriceTwd: 1, optionSignature: "forged" }), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: { code: "invalid_order_request" } });
    expect(saveOrderLine).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthorized", 401, "unauthorized"],
    ["forbidden", 403, "forbidden"],
    ["invalid_order", 400, "invalid_order"],
    ["locked", 423, "room_locked"],
  ])("maps %s to a fixed safe response", async (code, status, responseCode) => {
    saveOrderLine.mockRejectedValue(new OrderMutationError(code));

    const response = await POST(request(), context());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code: responseCode } });
  });

  it("returns a fresh trusted line with a stale-version conflict", async () => {
    const line = { id: "60000000-0000-4000-8000-000000000006", version: 4 };
    saveOrderLine.mockRejectedValue(new OrderMutationError("stale_version", line));

    const response = await POST(request(), context());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: "stale_version" }, line });
  });

  it("does not return a stale conflict without a trusted fresh line", async () => {
    saveOrderLine.mockRejectedValue(new OrderMutationError("stale_version"));

    const response = await POST(request(), context());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "order_request_failed" },
    });
  });

  it("runs mutation metadata checks before the order mutation", async () => {
    const response = await POST(request(body, { origin: "https://evil.test" }), context());

    expect(response.status).toBe(403);
    expect(saveOrderLine).not.toHaveBeenCalled();
  });
});
