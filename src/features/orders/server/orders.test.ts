import { beforeEach, describe, expect, it, vi } from "vitest";

const { createUserScopedSupabaseClient } = vi.hoisted(() => ({
  createUserScopedSupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createUserScopedSupabaseClient }));

import {
  OrderMutationError,
  removeOrderLine,
  saveOrderLine,
} from "./orders";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const ITEM_ID = "20000000-0000-4000-8000-000000000002";
const LINE_ID = "30000000-0000-4000-8000-000000000003";
const MUTATION_ID = "40000000-0000-4000-8000-000000000004";
const OPTION_GROUP_ID = "50000000-0000-4000-8000-000000000005";
const OPTION_ID = "60000000-0000-4000-8000-000000000006";
const PARTICIPANT_ID = "70000000-0000-4000-8000-000000000007";

const trustedLine = {
  id: LINE_ID,
  participantId: PARTICIPANT_ID,
  itemId: ITEM_ID,
  quantity: 2,
  unitPriceTwd: 90,
  version: 3,
  options: [{ optionGroupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
};

describe("order mutations", () => {
  const getUser = vi.fn();
  const rpc = vi.fn();
  const broadcast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user-id" } }, error: null });
    rpc.mockResolvedValue({
      data: { outcome: "upserted", roomVersion: 4, line: trustedLine },
      error: null,
    });
    broadcast.mockResolvedValue(undefined);
    createUserScopedSupabaseClient.mockResolvedValue({ auth: { getUser }, rpc });
  });

  it("saves through exactly one user-scoped upsert RPC and returns its trusted line", async () => {
    await expect(
      saveOrderLine(
        {
          roomId: ROOM_ID,
          mutationId: MUTATION_ID,
          itemId: ITEM_ID,
          selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
          quantity: 2,
          expectedVersion: 0,
        },
        { broadcast },
      ),
    ).resolves.toEqual({
      id: LINE_ID,
      participantId: PARTICIPANT_ID,
      itemId: ITEM_ID,
      selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
      quantity: 2,
      unitPriceTwd: 90,
      version: 3,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("upsert_order_line", {
      p_room_id: ROOM_ID,
      p_item_id: ITEM_ID,
      p_option_ids: [OPTION_ID],
      p_quantity: 2,
      p_expected_version: 0,
      p_mutation_id: MUTATION_ID,
    });
    expect(broadcast).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      version: 4,
      entity: "order",
      action: "upserted",
    });
  });

  it("deletes through exactly one user-scoped delete RPC", async () => {
    rpc.mockResolvedValue({
      data: {
        outcome: "deleted",
        roomVersion: 5,
        orderLineId: LINE_ID,
        participantId: PARTICIPANT_ID,
        version: 3,
      },
      error: null,
    });

    await expect(
      removeOrderLine(
        {
          roomId: ROOM_ID,
          lineId: LINE_ID,
          mutationId: MUTATION_ID,
          expectedVersion: 3,
        },
        { broadcast },
      ),
    ).resolves.toEqual({
      orderLineId: LINE_ID,
      participantId: PARTICIPANT_ID,
      version: 3,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("delete_order_line", {
      p_room_id: ROOM_ID,
      p_order_line_id: LINE_ID,
      p_expected_version: 3,
      p_mutation_id: MUTATION_ID,
    });
    expect(broadcast).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      version: 5,
      entity: "order",
      action: "deleted",
    });
  });

  it("returns a validated fresh line from a stale upsert envelope", async () => {
    rpc.mockResolvedValue({
      data: { outcome: "stale", line: trustedLine },
      error: null,
    });

    const mutation = saveOrderLine({
      roomId: ROOM_ID,
      mutationId: MUTATION_ID,
      itemId: ITEM_ID,
      selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
      quantity: 2,
      expectedVersion: 2,
    });

    await expect(mutation).rejects.toEqual(
      new OrderMutationError("stale_version", {
        id: LINE_ID,
        participantId: PARTICIPANT_ID,
        itemId: ITEM_ID,
        selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
        quantity: 2,
        unitPriceTwd: 90,
        version: 3,
      }),
    );
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("returns a validated fresh line from a stale delete envelope", async () => {
    rpc.mockResolvedValue({
      data: { outcome: "stale", line: trustedLine },
      error: null,
    });

    const mutation = removeOrderLine({
      roomId: ROOM_ID,
      lineId: LINE_ID,
      mutationId: MUTATION_ID,
      expectedVersion: 2,
    });

    await expect(mutation).rejects.toEqual(
      new OrderMutationError("stale_version", {
        id: LINE_ID,
        participantId: PARTICIPANT_ID,
        itemId: ITEM_ID,
        selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
        quantity: 2,
        unitPriceTwd: 90,
        version: 3,
      }),
    );
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["42501", "unauthorized"],
    ["P2001", "forbidden"],
    ["P2002", "locked"],
    ["P2004", "invalid_order"],
    ["P2005", "invalid_order"],
  ] as const)("maps RPC %s to fixed %s", async (rpcCode, code) => {
    rpc.mockResolvedValue({ data: null, error: { code: rpcCode, message: "private database detail" } });

    await expect(
      saveOrderLine({
        roomId: ROOM_ID,
        mutationId: MUTATION_ID,
        itemId: ITEM_ID,
        selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
        quantity: 2,
        expectedVersion: 0,
      }),
    ).rejects.toEqual(new OrderMutationError(code));
  });

  it("does not trust a bare stale database error without a fresh line", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "P2003",
        message: "private database detail",
        details: JSON.stringify({ line: trustedLine }),
      },
    });

    await expect(
      saveOrderLine({
        roomId: ROOM_ID,
        mutationId: MUTATION_ID,
        itemId: ITEM_ID,
        selectedOptions: [{ groupId: OPTION_GROUP_ID, optionId: OPTION_ID }],
        quantity: 2,
        expectedVersion: 2,
      }),
    ).rejects.toEqual(new OrderMutationError("mutation_failed"));
  });

  it("rejects unauthenticated callers before the RPC", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(
      removeOrderLine({ roomId: ROOM_ID, lineId: LINE_ID, mutationId: MUTATION_ID, expectedVersion: 3 }),
    ).rejects.toEqual(new OrderMutationError("unauthorized"));
    expect(rpc).not.toHaveBeenCalled();
  });
});
