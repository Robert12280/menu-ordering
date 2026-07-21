import { beforeEach, describe, expect, it, vi } from "vitest";

const { removeOrderLine, OrderMutationError } = vi.hoisted(() => ({
  removeOrderLine: vi.fn(),
  OrderMutationError: class OrderMutationError extends Error {
    constructor(public readonly code: string, public readonly latestLine?: unknown) {
      super(code);
    }
  },
}));

vi.mock("@/features/orders/server/orders", () => ({ removeOrderLine, OrderMutationError }));

import { DELETE } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const LINE_ID = "20000000-0000-4000-8000-000000000002";
const body = { mutationId: "30000000-0000-4000-8000-000000000003", expectedVersion: 3 };

function context(roomId = ROOM_ID, lineId = LINE_ID) {
  return { params: Promise.resolve({ roomId, lineId }) };
}

function request(value: unknown = body) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/orders/${LINE_ID}`, {
    method: "DELETE",
    headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost" },
    body: JSON.stringify(value),
  });
}

describe("DELETE /api/rooms/:roomId/orders/:lineId", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passes a validated deletion request to the single-RPC mutation", async () => {
    const deleted = { orderLineId: LINE_ID, participantId: "40000000-0000-4000-8000-000000000004", version: 3 };
    removeOrderLine.mockResolvedValue(deleted);

    const response = await DELETE(request(), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ deleted });
    expect(removeOrderLine).toHaveBeenCalledWith({ roomId: ROOM_ID, lineId: LINE_ID, ...body });
  });

  it("returns a fresh trusted line with a stale delete conflict", async () => {
    const line = {
      id: LINE_ID,
      participantId: "40000000-0000-4000-8000-000000000004",
      itemId: "50000000-0000-4000-8000-000000000005",
      selectedOptions: [],
      quantity: 2,
      unitPriceTwd: 90,
      version: 4,
    };
    removeOrderLine.mockRejectedValue(new OrderMutationError("stale_version", line));

    const response = await DELETE(request(), context());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: "stale_version" }, line });
  });

  it("does not return a stale conflict without a trusted fresh line", async () => {
    removeOrderLine.mockRejectedValue(new OrderMutationError("stale_version"));

    const response = await DELETE(request(), context());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "order_request_failed" },
    });
  });

  it("rejects forged fields outside the strict delete schema", async () => {
    const response = await DELETE(
      request({ ...body, participantId: "forged", unitPriceTwd: 1 }),
      context(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_order_request" },
    });
    expect(removeOrderLine).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthorized", 401, "unauthorized"],
    ["forbidden", 403, "forbidden"],
    ["locked", 423, "room_locked"],
  ])("maps %s to a fixed safe response", async (code, status, responseCode) => {
    removeOrderLine.mockRejectedValue(new OrderMutationError(code));

    const response = await DELETE(request(), context());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code: responseCode } });
  });
});
