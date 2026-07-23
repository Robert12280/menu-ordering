import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuDraftCategory } from "../domain/menu-draft";

const { createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  createServiceRoleSupabaseClient: vi.fn(),
}));
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleSupabaseClient,
}));
vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));

import {
  broadcastRoomCorrection,
  CorrectOpenMenuError,
  correctOpenMenu,
} from "./correct-open-menu";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const HOST_ID = "20000000-0000-4000-8000-000000000002";
const CATEGORY_ID = "30000000-0000-4000-8000-000000000003";
const ITEM_ID = "40000000-0000-4000-8000-000000000004";
const LINE_ID = "50000000-0000-4000-8000-000000000005";
const PARTICIPANT_ID = "60000000-0000-4000-8000-000000000006";

const categories: MenuDraftCategory[] = [
  {
    id: CATEGORY_ID,
    name: "主餐",
    items: [
      {
        id: ITEM_ID,
        name: "牛肉麵",
        description: null,
        basePriceTwd: 190,
        optionGroups: [],
      },
    ],
  },
];

function correctedResult(affectedLines: unknown[] = []) {
  return {
    outcome: "corrected",
    roomVersion: 9,
    draft: { version: 4, categories, warnings: [] },
    impact: { affectedLines },
  };
}

describe("correctOpenMenu", () => {
  const rpc = vi.fn();
  const broadcast = vi.fn();
  const httpSend = vi.fn();
  const realtimeChannel = { httpSend };
  const channel = vi.fn(() => realtimeChannel);
  const removeChannel = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: correctedResult(), error: null });
    broadcast.mockResolvedValue(undefined);
    httpSend.mockResolvedValue({ success: true });
    removeChannel.mockResolvedValue("ok");
    createServiceRoleSupabaseClient.mockReturnValue({
      rpc,
      channel,
      removeChannel,
    });
  });

  it("sends only safe correction invalidation fields on the private room topic", async () => {
    await expect(
      broadcastRoomCorrection({
        roomId: ROOM_ID,
        version: 9,
        entity: "menu",
        action: "corrected",
      }),
    ).resolves.toBeUndefined();

    expect(channel).toHaveBeenCalledWith(`room:${ROOM_ID}`, {
      config: { private: true },
    });
    expect(httpSend).toHaveBeenCalledWith("room_changed", {
      roomId: ROOM_ID,
      version: 9,
      entity: "menu",
      action: "corrected",
    });
    expect(removeChannel).toHaveBeenCalledWith(realtimeChannel);
  });

  it("applies label and category corrections through one transaction without impact notices", async () => {
    await expect(
      correctOpenMenu(
        {
          roomId: ROOM_ID,
          hostId: HOST_ID,
          expectedVersion: 3,
          categories,
        },
        { broadcast },
      ),
    ).resolves.toEqual(correctedResult());

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("correct_open_menu", {
      p_room_id: ROOM_ID,
      p_host_user_id: HOST_ID,
      p_expected_version: 3,
      p_categories: categories,
      p_confirm_affected_line_ids: [],
    });
    expect(broadcast).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      version: 9,
      entity: "menu",
      action: "corrected",
    });
  });

  it("returns participant-specific price impact after every affected line is recalculated", async () => {
    const priceImpact = {
      lineId: LINE_ID,
      participantId: PARTICIPANT_ID,
      itemId: ITEM_ID,
      itemName: "牛肉麵",
      kind: "price_changed",
      previousUnitPriceTwd: 180,
      unitPriceTwd: 190,
    };
    rpc.mockResolvedValue({ data: correctedResult([priceImpact]), error: null });

    await expect(
      correctOpenMenu({
        roomId: ROOM_ID,
        hostId: HOST_ID,
        expectedVersion: 3,
        categories,
      }),
    ).resolves.toMatchObject({ impact: { affectedLines: [priceImpact] } });
  });

  it("returns a 409 error with the fresh deletion preview when confirmation is mismatched", async () => {
    const cancelledImpact = {
      lineId: LINE_ID,
      participantId: PARTICIPANT_ID,
      itemId: ITEM_ID,
      itemName: "牛肉麵",
      kind: "order_cancelled",
      previousUnitPriceTwd: 180,
      unitPriceTwd: null,
    };
    rpc.mockResolvedValue({
      data: {
        outcome: "confirmation_required",
        roomVersion: 8,
        impact: { affectedLines: [cancelledImpact] },
      },
      error: null,
    });

    const correction = correctOpenMenu({
      roomId: ROOM_ID,
      hostId: HOST_ID,
      expectedVersion: 3,
      categories: [],
      confirmAffectedLineIds: ["70000000-0000-4000-8000-000000000007"],
    });

    await expect(correction).rejects.toMatchObject({
      code: "confirmation_required",
      status: 409,
      impact: { affectedLines: [cancelledImpact] },
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it.each([
    ["42501", "forbidden"],
    ["P2010", "not_open"],
    ["P2011", "stale_version"],
    ["22023", "invalid_menu"],
  ] as const)("maps locked transaction rejection %s to %s", async (rpcCode, code) => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: rpcCode, message: "private database detail" },
    });

    await expect(
      correctOpenMenu({
        roomId: ROOM_ID,
        hostId: HOST_ID,
        expectedVersion: 3,
        categories,
      }),
    ).rejects.toEqual(new CorrectOpenMenuError(code));
    expect(broadcast).not.toHaveBeenCalled();
    expect(safeLogger.error).toHaveBeenCalledWith("correct_open_menu_failed", {
      roomId: ROOM_ID,
      errorCode: code,
      status: "failed",
    });
  });
});
