import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { buildOrderSummary, OrderSummary } from "./order-summary";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const ALICE_ID = "20000000-0000-4000-8000-000000000002";
const BOB_ID = "30000000-0000-4000-8000-000000000003";
const CAROL_ID = "40000000-0000-4000-8000-000000000004";
const TEA_ID = "50000000-0000-4000-8000-000000000005";
const TOAST_ID = "60000000-0000-4000-8000-000000000006";
const SIZE_ID = "70000000-0000-4000-8000-000000000007";
const LARGE_ID = "80000000-0000-4000-8000-000000000008";
const SMALL_ID = "90000000-0000-4000-8000-000000000009";

function snapshot(): RoomSnapshot {
  return {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version: 9,
    status: "locked",
    currentParticipantId: ALICE_ID,
    categories: [
      {
        id: "a0000000-0000-4000-8000-00000000000a",
        name: "餐點",
        position: 0,
        items: [
          {
            id: TEA_ID,
            name: "紅茶",
            description: null,
            basePriceTwd: 60,
            position: 0,
            optionGroups: [
              {
                id: SIZE_ID,
                name: "容量",
                minSelect: 1,
                maxSelect: 1,
                position: 0,
                options: [
                  { id: LARGE_ID, name: "大杯", priceDeltaTwd: 10, position: 0 },
                  { id: SMALL_ID, name: "小杯", priceDeltaTwd: 0, position: 1 },
                ],
              },
            ],
          },
          {
            id: TOAST_ID,
            name: "吐司",
            description: null,
            basePriceTwd: 50,
            position: 1,
            optionGroups: [],
          },
        ],
      },
    ],
    members: [
      { id: ALICE_ID, nickname: "小美", role: "host", online: true },
      { id: BOB_ID, nickname: "阿明", role: "guest", online: true },
      { id: CAROL_ID, nickname: "佳佳", role: "guest", online: false },
    ],
    orderLines: [
      { id: "b0000000-0000-4000-8000-00000000000b", participantId: ALICE_ID, itemId: TEA_ID, selectedOptions: [{ groupId: SIZE_ID, optionId: LARGE_ID }], quantity: 2, unitPriceTwd: 70, version: 1 },
      { id: "c0000000-0000-4000-8000-00000000000c", participantId: BOB_ID, itemId: TEA_ID, selectedOptions: [{ groupId: SIZE_ID, optionId: LARGE_ID }], quantity: 1, unitPriceTwd: 70, version: 1 },
      { id: "d0000000-0000-4000-8000-00000000000d", participantId: CAROL_ID, itemId: TEA_ID, selectedOptions: [{ groupId: SIZE_ID, optionId: SMALL_ID }], quantity: 1, unitPriceTwd: 60, version: 1 },
      { id: "e0000000-0000-4000-8000-00000000000e", participantId: ALICE_ID, itemId: TOAST_ID, selectedOptions: [], quantity: 1, unitPriceTwd: 50, version: 1 },
    ],
    notices: [],
  };
}

afterEach(cleanup);

describe("order summary", () => {
  it("aggregates matching item/options and keeps different options separate", () => {
    const summary = buildOrderSummary(snapshot());

    expect(summary.byItem).toHaveLength(3);
    expect(summary.byItem).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemName: "紅茶",
          optionNames: ["大杯"],
          quantity: 3,
          subtotalTwd: 210,
          participants: [
            expect.objectContaining({ nickname: "小美", quantity: 2, subtotalTwd: 140 }),
            expect.objectContaining({ nickname: "阿明", quantity: 1, subtotalTwd: 70 }),
          ],
        }),
        expect.objectContaining({
          itemName: "紅茶",
          optionNames: ["小杯"],
          quantity: 1,
          subtotalTwd: 60,
        }),
      ]),
    );
  });

  it("keeps participant totals and both projections equal to one grand total", () => {
    const summary = buildOrderSummary(snapshot());

    expect(summary.grandTotalTwd).toBe(320);
    expect(summary.byItem.reduce((total, row) => total + row.subtotalTwd, 0)).toBe(320);
    expect(summary.byParticipant).toEqual([
      expect.objectContaining({ nickname: "小美", totalTwd: 190 }),
      expect.objectContaining({ nickname: "阿明", totalTwd: 70 }),
      expect.objectContaining({ nickname: "佳佳", totalTwd: 60 }),
    ]);
    expect(
      summary.byParticipant.reduce((total, participant) => total + participant.totalTwd, 0),
    ).toBe(320);
  });

  it("renders item and participant tabs with attribution and the same grand total", async () => {
    const user = userEvent.setup();
    render(<OrderSummary snapshot={snapshot()} />);

    expect(screen.getByRole("heading", { name: "點餐結算" })).toBeVisible();
    expect(screen.getByText("總計 NT$320")).toBeVisible();
    const itemPanel = screen.getByRole("tabpanel", { name: "依品項" });
    expect(within(itemPanel).getByText("小美 2 份")).toBeVisible();
    expect(within(itemPanel).getByText("阿明 1 份")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "依參與者" }));
    const participantPanel = screen.getByRole("tabpanel", { name: "依參與者" });
    expect(within(participantPanel).getByRole("heading", { name: "小美" })).toBeVisible();
    expect(within(participantPanel).getByText("NT$190")).toBeVisible();
    expect(screen.getByText("總計 NT$320")).toBeVisible();
  });

  it("presents the grand total and item prices as the primary settlement information", () => {
    const settlementSnapshot = snapshot();
    settlementSnapshot.orderLines = [
      {
        ...settlementSnapshot.orderLines[0]!,
        quantity: 2,
        unitPriceTwd: 72,
      },
      {
        ...settlementSnapshot.orderLines[1]!,
        unitPriceTwd: 70,
      },
    ];

    render(<OrderSummary snapshot={settlementSnapshot} />);

    expect(screen.getByRole("heading", { name: "點餐結算" })).toBeVisible();
    expect(screen.getByText("總計 NT$214")).toHaveClass("summary-grand-total");
    expect(screen.getByRole("tab", { name: "依品項" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("NT$144")).toHaveClass("tabular-nums");
    expect(screen.getByText("NT$70")).toHaveClass("tabular-nums");
    expect(screen.getByText("小美 2 份")).toHaveClass("tabular-nums");
    expect(screen.getByText("阿明 1 份")).toHaveClass("tabular-nums");
  });

  it("shows the shared empty state in both settlement views", async () => {
    const user = userEvent.setup();
    const emptySnapshot = snapshot();
    emptySnapshot.orderLines = [];

    render(<OrderSummary snapshot={emptySnapshot} />);

    expect(
      screen.getByRole("heading", { name: "這個房間沒有點餐內容" }),
    ).toBeVisible();
    expect(
      screen.getByText("點餐已結束，因此目前沒有需要結算的項目。"),
    ).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "依參與者" }));

    expect(
      screen.getByRole("heading", { name: "這個房間沒有點餐內容" }),
    ).toBeVisible();
    expect(
      screen.getByText("點餐已結束，因此目前沒有需要結算的項目。"),
    ).toBeVisible();
  });

  it("uses roving focus and supports all standard horizontal tab keys", async () => {
    const user = userEvent.setup();
    render(<OrderSummary snapshot={snapshot()} />);
    const itemTab = screen.getByRole("tab", { name: "依品項" });
    const participantTab = screen.getByRole("tab", { name: "依參與者" });

    expect(itemTab).toHaveAttribute("tabindex", "0");
    expect(participantTab).toHaveAttribute("tabindex", "-1");
    itemTab.focus();

    await user.keyboard("{ArrowRight}");
    expect(participantTab).toHaveFocus();
    expect(participantTab).toHaveAttribute("aria-selected", "true");
    expect(participantTab).toHaveAttribute("tabindex", "0");
    expect(itemTab).toHaveAttribute("tabindex", "-1");

    await user.keyboard("{ArrowLeft}");
    expect(itemTab).toHaveFocus();
    await user.keyboard("{End}");
    expect(participantTab).toHaveFocus();
    await user.keyboard("{Home}");
    expect(itemTab).toHaveFocus();
  });
});
