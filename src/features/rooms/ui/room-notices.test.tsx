import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomNoticeView } from "../domain/room-snapshot";
import { RoomNotices } from "./room-notices";

const PARTICIPANT_ID = "10000000-0000-4000-8000-000000000001";
const OTHER_PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";

const notices: RoomNoticeView[] = [
  {
    id: "30000000-0000-4000-8000-000000000003",
    kind: "price_changed",
    message: "價格已變更",
    affectedParticipantId: PARTICIPANT_ID,
    itemId: "40000000-0000-4000-8000-000000000004",
    itemName: "牛肉麵",
    previousUnitPriceTwd: 180,
    unitPriceTwd: 190,
    createdAt: "2026-07-21T01:00:00.000Z",
    readAt: null,
  },
  {
    id: "50000000-0000-4000-8000-000000000005",
    kind: "order_cancelled",
    message: "訂單已取消",
    affectedParticipantId: PARTICIPANT_ID,
    itemId: "60000000-0000-4000-8000-000000000006",
    itemName: "紅茶",
    previousUnitPriceTwd: 40,
    unitPriceTwd: null,
    createdAt: "2026-07-21T02:00:00.000Z",
    readAt: null,
  },
  {
    id: "70000000-0000-4000-8000-000000000007",
    kind: "price_changed",
    message: "不應顯示",
    affectedParticipantId: OTHER_PARTICIPANT_ID,
    itemName: "他人的餐點",
    createdAt: "2026-07-21T03:00:00.000Z",
    readAt: null,
  },
  {
    id: "80000000-0000-4000-8000-000000000008",
    kind: "order_cancelled",
    message: "已讀",
    affectedParticipantId: PARTICIPANT_ID,
    itemName: "已讀餐點",
    createdAt: "2026-07-21T00:00:00.000Z",
    readAt: "2026-07-21T00:10:00.000Z",
  },
];

describe("RoomNotices", () => {
  afterEach(cleanup);

  it("shows only unread participant notices with affected item and price details", () => {
    render(
      <RoomNotices
        notices={notices}
        currentParticipantId={PARTICIPANT_ID}
        onMarkRead={vi.fn()}
      />,
    );

    expect(screen.getByText("牛肉麵")).toBeVisible();
    expect(screen.getByText(/NT\$180/)).toBeVisible();
    expect(screen.getByText(/NT\$190/)).toBeVisible();
    expect(screen.getByText("紅茶")).toBeVisible();
    expect(screen.getByText(/NT\$40/)).toBeVisible();
    expect(screen.getByText(/調整為已取消/)).toBeVisible();
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.queryByText("他人的餐點")).not.toBeInTheDocument();
    expect(screen.queryByText("已讀餐點")).not.toBeInTheDocument();
  });

  it("shows global notices without an unsupported mark-read action", async () => {
    const user = userEvent.setup();
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    render(
      <RoomNotices
        notices={[
          {
            id: "90000000-0000-4000-8000-000000000009",
            kind: "order_cancelled",
            message: "全體通知",
            affectedParticipantId: null,
            itemName: "共用餐點",
            previousUnitPriceTwd: 60,
            unitPriceTwd: null,
            createdAt: "2026-07-21T04:00:00.000Z",
            readAt: null,
          },
        ]}
        currentParticipantId={PARTICIPANT_ID}
        onMarkRead={onMarkRead}
      />,
    );

    expect(screen.getByText("共用餐點")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it("marks one notice read and removes only its unread presentation", async () => {
    const user = userEvent.setup();
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    render(
      <RoomNotices
        notices={notices}
        currentParticipantId={PARTICIPANT_ID}
        onMarkRead={onMarkRead}
      />,
    );

    await user.click(screen.getByRole("button", { name: "將牛肉麵通知標為已讀" }));

    expect(onMarkRead).toHaveBeenCalledWith(
      "30000000-0000-4000-8000-000000000003",
    );
    expect(screen.queryByText("牛肉麵")).not.toBeInTheDocument();
    expect(screen.getByText("紅茶")).toBeVisible();
    expect(notices[0].readAt).toBeNull();
  });
});
