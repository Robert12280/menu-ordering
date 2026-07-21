import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { OrderTabs } from "./order-tabs";

const GUEST_ID = "20000000-0000-4000-8000-000000000002";
const HOST_ID = "30000000-0000-4000-8000-000000000003";
const ITEM_ID = "40000000-0000-4000-8000-000000000004";
const GROUP_ID = "50000000-0000-4000-8000-000000000005";
const OPTION_ID = "60000000-0000-4000-8000-000000000006";
const ALT_OPTION_ID = "61000000-0000-4000-8000-000000000006";

function snapshot(currentParticipantId = GUEST_ID): RoomSnapshot {
  return {
    schemaVersion: 1,
    roomId: "10000000-0000-4000-8000-000000000001",
    version: 5,
    status: "open",
    currentParticipantId,
    categories: [
      {
        id: "70000000-0000-4000-8000-000000000007",
        name: "飲料",
        position: 0,
        items: [
          {
            id: ITEM_ID,
            name: "珍珠奶茶",
            description: "固定甜度",
            basePriceTwd: 60,
            position: 0,
            optionGroups: [
              {
                id: GROUP_ID,
                name: "容量",
                minSelect: 1,
                maxSelect: 1,
                position: 0,
                options: [{ id: OPTION_ID, name: "大杯", priceDeltaTwd: 10, position: 0 }],
              },
            ],
          },
        ],
      },
      { id: "80000000-0000-4000-8000-000000000008", name: "點心", position: 1, items: [] },
    ],
    members: [
      { id: GUEST_ID, nickname: "小美", role: "guest", online: true },
      { id: HOST_ID, nickname: "主揪", role: "host", online: true },
    ],
    orderLines: [
      { id: "90000000-0000-4000-8000-000000000009", participantId: GUEST_ID, itemId: ITEM_ID, selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }], quantity: 2, unitPriceTwd: 72, version: 1 },
      { id: "a0000000-0000-4000-8000-00000000000a", participantId: HOST_ID, itemId: ITEM_ID, selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }], quantity: 1, unitPriceTwd: 70, version: 1 },
    ],
    notices: [],
  };
}

afterEach(cleanup);

describe("OrderTabs", () => {
  it("renders category navigation, item totals, member context, and all tabs", async () => {
    const user = userEvent.setup();
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={vi.fn()} />);

    const categoryNav = screen.getByRole("navigation", { name: "菜單分類" });
    expect(within(categoryNav).getByRole("link", { name: "飲料" })).toHaveAttribute("href", "#category-70000000-0000-4000-8000-000000000007");
    expect(within(categoryNav).getByRole("link", { name: "點心" })).toBeVisible();
    const card = screen.getByRole("button", { name: "自訂 珍珠奶茶" });
    expect(card).toHaveTextContent("起 NT$70");
    expect(card).toHaveTextContent("全桌 3 份");
    expect(screen.getByText("小美（你）").closest("li")).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("我的點餐 2 份")).toBeVisible();
    expect(screen.getByText("NT$144")).toBeVisible();
    expect(screen.queryByRole("button", { name: "結束點餐" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "大家點了什麼" }));
    expect(screen.getByRole("heading", { name: "主揪" })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "我的點餐" }));
    expect(screen.getByRole("button", { name: "編輯 珍珠奶茶" })).toBeVisible();
  });

  it("shows an enabled end-order control only to the current host", () => {
    const { unmount } = render(<OrderTabs initialSnapshot={snapshot(HOST_ID)} saveLine={vi.fn()} removeLine={vi.fn()} />);
    expect(screen.getByRole("button", { name: "結束點餐" })).toBeEnabled();
    unmount();
    render(<OrderTabs initialSnapshot={snapshot(GUEST_ID)} saveLine={vi.fn()} removeLine={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "結束點餐" })).not.toBeInTheDocument();
  });

  it("uses roving tab focus and supports all ARIA tab navigation keys", async () => {
    const user = userEvent.setup();
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={vi.fn()} />);

    const menuTab = screen.getByRole("tab", { name: "菜單" });
    const everyoneTab = screen.getByRole("tab", { name: "大家點了什麼" });
    const mineTab = screen.getByRole("tab", { name: "我的點餐" });
    expect(menuTab).toHaveAttribute("tabindex", "0");
    expect(everyoneTab).toHaveAttribute("tabindex", "-1");
    expect(mineTab).toHaveAttribute("tabindex", "-1");

    menuTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(everyoneTab).toHaveFocus();
    expect(everyoneTab).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(mineTab).toHaveFocus();
    await user.keyboard("{Home}");
    expect(menuTab).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(mineTab).toHaveFocus();
  });

  it("adds, updates, and removes using the server-returned line", async () => {
    const user = userEvent.setup();
    const empty = snapshot();
    empty.orderLines = empty.orderLines.filter((line) => line.participantId !== GUEST_ID);
    const savedLine = { id: "b0000000-0000-4000-8000-00000000000b", participantId: GUEST_ID, itemId: ITEM_ID, selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }], quantity: 1, unitPriceTwd: 77, version: 2 };
    const saveLine = vi.fn().mockResolvedValueOnce(savedLine).mockResolvedValueOnce({ ...savedLine, quantity: 2, unitPriceTwd: 79, version: 3 });
    const removeLine = vi.fn().mockResolvedValue({ orderLineId: savedLine.id, participantId: GUEST_ID, version: 4 });
    render(<OrderTabs initialSnapshot={empty} saveLine={saveLine} removeLine={removeLine} />);

    await user.click(screen.getByRole("button", { name: "自訂 珍珠奶茶" }));
    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));
    await user.click(screen.getByRole("tab", { name: "我的點餐" }));

    expect(await screen.findByText("NT$77")).toBeVisible();
    expect(screen.getByTestId(`order-line-${savedLine.id}`)).toHaveAttribute("data-highlighted", "true");
    await user.click(screen.getByRole("button", { name: "編輯 珍珠奶茶" }));
    await user.click(screen.getByRole("button", { name: "增加數量" }));
    await user.click(screen.getByRole("button", { name: "更新我的點餐" }));
    expect(await screen.findByText("NT$158")).toBeVisible();
    expect(saveLine).toHaveBeenLastCalledWith(expect.objectContaining({ quantity: 2, expectedVersion: 2 }));

    await user.click(screen.getByRole("button", { name: "移除 珍珠奶茶" }));
    await waitFor(() => expect(removeLine).toHaveBeenCalledOnce());
    expect(screen.getByText("還沒有點餐")).toBeVisible();
  });

  it("removes the edited source line when the server merges it into a matching line", async () => {
    const user = userEvent.setup();
    const merged = snapshot();
    const item = merged.categories[0].items[0];
    item.optionGroups[0].options.push({
      id: ALT_OPTION_ID,
      name: "中杯",
      priceDeltaTwd: 0,
      position: 1,
    });
    const sourceLine = {
      ...merged.orderLines[0],
      selectedOptions: [{ groupId: GROUP_ID, optionId: ALT_OPTION_ID }],
      quantity: 1,
    };
    const targetLine = {
      id: "b0000000-0000-4000-8000-00000000000b",
      participantId: GUEST_ID,
      itemId: ITEM_ID,
      selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }],
      quantity: 2,
      unitPriceTwd: 70,
      version: 2,
    };
    merged.orderLines = [sourceLine, targetLine];
    const serverLine = { ...targetLine, quantity: 3, version: 3 };
    const saveLine = vi.fn().mockResolvedValue(serverLine);
    render(<OrderTabs initialSnapshot={merged} saveLine={saveLine} removeLine={vi.fn()} />);

    await user.click(screen.getByRole("tab", { name: "我的點餐" }));
    await user.click(within(screen.getByTestId(`order-line-${sourceLine.id}`)).getByRole("button", { name: "編輯 珍珠奶茶" }));
    await user.click(screen.getByRole("radio", { name: "大杯" }));
    await user.click(screen.getByRole("button", { name: "更新我的點餐" }));

    await waitFor(() => expect(screen.queryByTestId(`order-line-${sourceLine.id}`)).not.toBeInTheDocument());
    expect(screen.getAllByTestId(/^order-line-/)).toHaveLength(1);
    expect(screen.getByTestId(`order-line-${targetLine.id}`)).toHaveTextContent("3 份");
    expect(screen.getByText("我的點餐 3 份")).toBeVisible();
  });

  it("restores focus to the active tab after removing from the customizer", async () => {
    const user = userEvent.setup();
    const removeLine = vi.fn().mockResolvedValue(undefined);
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={removeLine} />);

    const mineTab = screen.getByRole("tab", { name: "我的點餐" });
    await user.click(mineTab);
    await user.click(screen.getByRole("button", { name: "編輯 珍珠奶茶" }));
    await user.click(screen.getByRole("button", { name: "移除此筆" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mineTab).toHaveFocus();
  });

  it("handles a direct remove rejection without deleting the line", async () => {
    const user = userEvent.setup();
    const removeLine = vi.fn().mockRejectedValue(new Error("network"));
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={removeLine} />);

    await user.click(screen.getByRole("tab", { name: "我的點餐" }));
    await user.click(screen.getByRole("button", { name: "移除 珍珠奶茶" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("點餐移除失敗，請再試一次");
    expect(screen.getByTestId("order-line-90000000-0000-4000-8000-000000000009")).toBeVisible();
  });
});
