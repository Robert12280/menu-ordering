import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  OrderOutboxEntry,
  OrderOutboxReplayResult,
} from "@/features/realtime/browser/order-outbox";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";

const realtimeMocks = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(async () => undefined),
  enqueue: vi.fn(),
  entries: vi.fn(() => [] as OrderOutboxEntry[]),
  replay: vi.fn(
    async (): Promise<OrderOutboxReplayResult> => ({
      replayed: [],
      discarded: 0,
    }),
  ),
  options: undefined as
    | undefined
    | {
        onStatus: (status: "syncing" | "online" | "offline" | "locked") => void;
        onSnapshot: (snapshot: RoomSnapshot) => void;
        replay: (
          snapshot: RoomSnapshot,
          signal?: AbortSignal,
        ) => Promise<{ replayed: unknown[]; discarded: number }>;
        signal?: AbortSignal;
      },
}));

vi.mock("@/features/realtime/browser/room-channel", () => ({
  connectRoomChannel: realtimeMocks.connect,
}));
vi.mock("@/features/realtime/browser/order-outbox", () => ({
  OrderOutbox: class OrderOutbox {
    enqueue = realtimeMocks.enqueue;
    entries = realtimeMocks.entries;
    replay = realtimeMocks.replay;
  },
}));

import { OrderTabs } from "./order-tabs";

const GUEST_ID = "20000000-0000-4000-8000-000000000002";
const HOST_ID = "30000000-0000-4000-8000-000000000003";
const ITEM_ID = "40000000-0000-4000-8000-000000000004";
const GROUP_ID = "50000000-0000-4000-8000-000000000005";
const OPTION_ID = "60000000-0000-4000-8000-000000000006";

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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  realtimeMocks.entries.mockReturnValue([]);
  realtimeMocks.options = undefined;
});

describe("OrderTabs", () => {
  it("shows snapshot notices and marks one read through the participant action", async () => {
    const user = userEvent.setup();
    const initialSnapshot = snapshot();
    initialSnapshot.notices = [
      {
        id: "b0000000-0000-4000-8000-00000000000b",
        kind: "price_changed",
        message: "價格已變更",
        affectedParticipantId: GUEST_ID,
        itemId: ITEM_ID,
        itemName: "珍珠奶茶",
        previousUnitPriceTwd: 70,
        unitPriceTwd: 72,
        createdAt: "2026-07-21T00:00:00.000Z",
        readAt: null,
      },
    ];
    const markNoticeRead = vi.fn().mockResolvedValue(undefined);

    render(
      <OrderTabs
        initialSnapshot={initialSnapshot}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        markNoticeRead={markNoticeRead}
      />,
    );

    expect(screen.getByText(/價格由 NT\$70 調整為 NT\$72/)).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "將珍珠奶茶通知標為已讀" }),
    );
    expect(markNoticeRead).toHaveBeenCalledWith(
      "b0000000-0000-4000-8000-00000000000b",
    );
  });

  it("renders category navigation, item totals, member context, and all tabs", async () => {
    const user = userEvent.setup();
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={vi.fn()} />);

    const categoryNav = screen.getByRole("navigation", { name: "菜單分類" });
    expect(within(categoryNav).getByRole("link", { name: "飲料" })).toHaveAttribute("href", "#category-70000000-0000-4000-8000-000000000007");
    expect(within(categoryNav).getByRole("link", { name: "點心" })).toBeVisible();
    const card = screen.getByRole("button", { name: "自訂 珍珠奶茶" });
    expect(card).toHaveTextContent("起 NT$70");
    expect(card).toHaveTextContent("全桌已點 3 份");
    expect(screen.getByText("小美（你）").closest("li")).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("我的餐點 2 份")).toBeVisible();
    expect(screen.getByText("NT$144")).toBeVisible();
    expect(screen.queryByRole("button", { name: "結束點餐" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "大家點了" }));
    expect(screen.getByRole("heading", { name: "主揪" })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "我的餐點" }));
    expect(screen.getByRole("button", { name: "編輯 珍珠奶茶" })).toBeVisible();
  });

  it("shows an enabled end-order control only to the current host", () => {
    const { unmount } = render(<OrderTabs initialSnapshot={snapshot(HOST_ID)} saveLine={vi.fn()} removeLine={vi.fn()} />);
    expect(screen.getByRole("button", { name: "結束點餐" })).toBeEnabled();
    unmount();
    render(<OrderTabs initialSnapshot={snapshot(GUEST_ID)} saveLine={vi.fn()} removeLine={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "結束點餐" })).not.toBeInTheDocument();
  });

  it("requires confirmation and renders the summary from the atomic lock snapshot", async () => {
    const user = userEvent.setup();
    const lockedSnapshot = {
      ...snapshot(HOST_ID),
      version: 6,
      status: "locked" as const,
      orderLines: [
        {
          ...snapshot(HOST_ID).orderLines[1]!,
          quantity: 3,
          unitPriceTwd: 80,
        },
      ],
    };
    const lockRoom = vi.fn().mockResolvedValue(lockedSnapshot);
    const historyState = window.history.state;
    const replaceState = vi.spyOn(window.history, "replaceState");
    render(
      <OrderTabs
        initialSnapshot={snapshot(HOST_ID)}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        lockRoom={lockRoom}
      />,
    );

    await user.click(screen.getByRole("button", { name: "結束點餐" }));
    expect(lockRoom).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "確認結束點餐" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "確認結束" }));
    expect(lockRoom).toHaveBeenCalledOnce();
    expect(lockRoom).toHaveBeenCalledWith(5);
    const summaryHeading = await screen.findByRole("heading", {
      name: "點餐結算",
    });
    expect(summaryHeading).toBeVisible();
    expect(summaryHeading).toHaveAttribute("tabindex", "-1");
    await waitFor(() => expect(summaryHeading).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已完成，已切換到點餐結算",
    );
    expect(screen.getByText("總計 NT$240")).toBeVisible();
    expect(screen.queryByText("總計 NT$214")).not.toBeInTheDocument();
    expect(replaceState).toHaveBeenCalledWith(
      historyState,
      "",
      `/rooms/${lockedSnapshot.roomId}/summary`,
    );
    replaceState.mockRestore();
  });

  it("uses roving tab focus and supports all ARIA tab navigation keys", async () => {
    const user = userEvent.setup();
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={vi.fn()} />);

    const menuTab = screen.getByRole("tab", { name: "菜單" });
    const everyoneTab = screen.getByRole("tab", { name: "大家點了" });
    const mineTab = screen.getByRole("tab", { name: "我的餐點" });
    expect(menuTab).toHaveAttribute("id", "order-tab-menu");
    expect(menuTab).toHaveAttribute("aria-controls", "order-panel-menu");
    expect(screen.getByRole("tabpanel", { name: "菜單" }))
      .toHaveAttribute("id", "order-panel-menu");
    expect(screen.getByRole("tabpanel", { name: "菜單" }))
      .toHaveAttribute("aria-labelledby", "order-tab-menu");
    expect(menuTab).toHaveAttribute("tabindex", "0");
    expect(everyoneTab).toHaveAttribute("tabindex", "-1");
    expect(mineTab).toHaveAttribute("tabindex", "-1");

    menuTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(everyoneTab).toHaveFocus();
    expect(everyoneTab).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(mineTab).toHaveFocus();
    expect(screen.getByRole("tabpanel", { name: "我的餐點" }))
      .toHaveAttribute("aria-labelledby", "order-tab-mine");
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
    await user.click(screen.getByRole("tab", { name: "我的餐點" }));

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

  it("restores focus to the active tab after removing from the customizer", async () => {
    const user = userEvent.setup();
    const removeLine = vi.fn().mockResolvedValue(undefined);
    render(<OrderTabs initialSnapshot={snapshot()} saveLine={vi.fn()} removeLine={removeLine} />);

    const mineTab = screen.getByRole("tab", { name: "我的餐點" });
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

    await user.click(screen.getByRole("tab", { name: "我的餐點" }));
    await user.click(screen.getByRole("button", { name: "移除 珍珠奶茶" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("點餐移除失敗，請再試一次");
    expect(screen.getByTestId("order-line-90000000-0000-4000-8000-000000000009")).toBeVisible();
  });

  it("shows realtime status and applies a trusted snapshot with row highlighting", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("syncing");
      return realtimeMocks.disconnect;
    });
    const user = userEvent.setup();
    render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    expect(await screen.findByText("同步中")).toBeVisible();
    await act(async () => {
      realtimeMocks.options?.onStatus("offline");
    });
    expect(screen.getByText("離線")).toBeVisible();

    const refreshed = snapshot();
    refreshed.version = 6;
    refreshed.orderLines = refreshed.orderLines.map((line) =>
      line.participantId === GUEST_ID
        ? { ...line, quantity: 3, version: 2, unitPriceTwd: 75 }
        : line,
    );
    await act(async () => {
      realtimeMocks.options?.onSnapshot(refreshed);
    });
    expect(screen.getByText("我的餐點 3 份")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "我的餐點" }));
    expect(screen.getByTestId("order-line-90000000-0000-4000-8000-000000000009"))
      .toHaveAttribute("data-highlighted", "true");

    await act(async () => {
      realtimeMocks.options?.onStatus("locked");
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀",
    );
  });

  it("treats locked sync status as read-only at every mutation entry", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    const user = userEvent.setup();
    render(
      <OrderTabs
        initialSnapshot={snapshot(HOST_ID)}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );
    await waitFor(() => expect(realtimeMocks.options).toBeDefined());
    await act(async () => realtimeMocks.options?.onStatus("locked"));

    expect(screen.getByRole("button", { name: "自訂 珍珠奶茶" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "結束點餐" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "我的餐點" }));
    expect(screen.queryByRole("button", { name: "編輯 珍珠奶茶" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "移除 珍珠奶茶" })).not.toBeInTheDocument();
  });

  it("keeps a locked trusted snapshot read-only when the channel reports online", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    const lockedSnapshot = { ...snapshot(), status: "locked" as const };

    render(
      <OrderTabs
        initialSnapshot={lockedSnapshot}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀",
    );
    expect(screen.getByRole("button", { name: "自訂 珍珠奶茶" }))
      .toBeDisabled();
  });

  it("single-flights repeated online starts and aborts an unmounted initial connect", async () => {
    let resolveConnect: ((disconnect: () => Promise<void>) => void) | undefined;
    realtimeMocks.connect.mockImplementation((options) => {
      realtimeMocks.options = options;
      return new Promise((resolve) => {
        resolveConnect = resolve;
      });
    });
    const { unmount } = render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );
    await waitFor(() => expect(realtimeMocks.connect).toHaveBeenCalledOnce());

    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    expect(realtimeMocks.connect).toHaveBeenCalledOnce();
    unmount();
    expect(realtimeMocks.options?.signal?.aborted).toBe(true);

    resolveConnect?.(realtimeMocks.disconnect);
    await waitFor(() => expect(realtimeMocks.disconnect).toHaveBeenCalledOnce());
  });

  it("queues a complete order input when saving while offline", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    const user = userEvent.setup();
    const empty = snapshot();
    empty.orderLines = empty.orderLines.filter((line) => line.participantId !== GUEST_ID);
    render(
      <OrderTabs
        initialSnapshot={empty}
        saveLine={vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    await user.click(screen.getByRole("button", { name: "自訂 珍珠奶茶" }));
    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));

    await waitFor(() => expect(realtimeMocks.enqueue).toHaveBeenCalledOnce());
    expect(realtimeMocks.enqueue).toHaveBeenCalledWith({
      mutationId: expect.any(String),
      itemId: ITEM_ID,
      selectedOptions: [{ groupId: GROUP_ID, optionId: OPTION_ID }],
      quantity: 1,
      expectedVersion: null,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "目前離線，1 筆變更會在恢復連線後同步",
    );
    expect(screen.queryByText("點餐儲存失敗，請再試一次")).not.toBeInTheDocument();
  });

  it("opens and focuses my order from the persistent dock", async () => {
    const user = userEvent.setup();
    render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", {
        name: "查看我的餐點，2 份，NT$144",
      }),
    );

    expect(screen.getByRole("tab", { name: "我的餐點" }))
      .toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "我的餐點" })).toHaveFocus();
  });

  it("does not report discarded changes after a successful replay is followed by lock", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    const user = userEvent.setup();
    const empty = snapshot();
    empty.orderLines = empty.orderLines.filter(
      (line) => line.participantId !== GUEST_ID,
    );
    render(
      <OrderTabs
        initialSnapshot={empty}
        saveLine={vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    await user.click(screen.getByRole("button", { name: "自訂 珍珠奶茶" }));
    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));
    await screen.findByText("目前離線，1 筆變更會在恢復連線後同步");

    realtimeMocks.replay.mockRejectedValueOnce(new Error("still offline"));
    await expect(
      realtimeMocks.options?.replay(snapshot()),
    ).rejects.toThrow("still offline");
    expect(screen.getByRole("status")).toHaveTextContent("1 筆變更");

    realtimeMocks.replay.mockResolvedValueOnce({
      replayed: [{ id: "replayed-line" }],
      discarded: 0,
    });
    await act(async () => {
      await realtimeMocks.options?.replay(snapshot());
    });
    expect(screen.getByRole("status")).not.toHaveTextContent("1 筆變更");

    await act(async () => realtimeMocks.options?.onStatus("locked"));
    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "離線變更無法套用",
    );
  });

  it("initializes offline history from persisted outbox entries after reload", async () => {
    realtimeMocks.entries.mockReturnValue([
      {
        input: {
          mutationId: "persisted-1",
          itemId: ITEM_ID,
          selectedOptions: [],
          quantity: 1,
          expectedVersion: null,
        },
        createdAt: "2026-07-27T00:00:00.000Z",
      },
      {
        input: {
          mutationId: "persisted-2",
          itemId: ITEM_ID,
          selectedOptions: [],
          quantity: 1,
          expectedVersion: null,
        },
        createdAt: "2026-07-27T00:00:01.000Z",
      },
    ]);
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("offline");
      return realtimeMocks.disconnect;
    });

    render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "目前離線，2 筆變更會在恢復連線後同步",
      );
    });
  });

  it("syncs the queued count from remaining persisted entries after a partial replay failure", async () => {
    const persistedEntry = {
      input: {
        mutationId: "persisted-1",
        itemId: ITEM_ID,
        selectedOptions: [],
        quantity: 1,
        expectedVersion: null,
      },
      createdAt: "2026-07-27T00:00:00.000Z",
    };
    realtimeMocks.entries
      .mockReturnValueOnce([persistedEntry, { ...persistedEntry, input: {
        ...persistedEntry.input,
        mutationId: "persisted-2",
      } }])
      .mockReturnValue([persistedEntry]);
    realtimeMocks.replay.mockRejectedValueOnce(new Error("still offline"));
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("offline");
      return realtimeMocks.disconnect;
    });
    render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );
    await screen.findByText(/2 筆變更/u);

    await act(async () => {
      await expect(realtimeMocks.options?.replay(snapshot())).rejects.toThrow(
        "still offline",
      );
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "目前離線，1 筆變更會在恢復連線後同步",
    );
  });

  it("keeps truthful discard history after a locked replay clears persisted entries", async () => {
    const persistedEntry = {
      input: {
        mutationId: "persisted-1",
        itemId: ITEM_ID,
        selectedOptions: [],
        quantity: 1,
        expectedVersion: null,
      },
      createdAt: "2026-07-27T00:00:00.000Z",
    };
    realtimeMocks.entries
      .mockReturnValueOnce([persistedEntry])
      .mockReturnValue([]);
    realtimeMocks.replay.mockResolvedValueOnce({
      replayed: [],
      discarded: 1,
      reason: "無法同步：點餐已結束",
    });
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("offline");
      return realtimeMocks.disconnect;
    });
    render(
      <OrderTabs
        initialSnapshot={snapshot()}
        saveLine={vi.fn()}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );
    await screen.findByText(/1 筆變更/u);

    await act(async () => {
      await realtimeMocks.options?.replay({
        ...snapshot(),
        status: "locked",
      });
      realtimeMocks.options?.onStatus("locked");
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀，離線變更無法套用",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("1 筆");
  });

  it("does not count a change when persisting it to the outbox fails", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    realtimeMocks.enqueue.mockImplementationOnce(() => {
      throw new Error("storage unavailable");
    });
    const user = userEvent.setup();
    const empty = snapshot();
    empty.orderLines = empty.orderLines.filter(
      (line) => line.participantId !== GUEST_ID,
    );
    render(
      <OrderTabs
        initialSnapshot={empty}
        saveLine={vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    await user.click(screen.getByRole("button", { name: "自訂 珍珠奶茶" }));
    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));

    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText(/1 筆變更/)).not.toBeInTheDocument();

    await act(async () => realtimeMocks.options?.onStatus("locked"));
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "離線變更無法套用",
    );
  });

  it("explains that locked rooms are read-only and queued changes were not applied", async () => {
    realtimeMocks.connect.mockImplementation(async (options) => {
      realtimeMocks.options = options;
      options.onStatus("online");
      return realtimeMocks.disconnect;
    });
    const user = userEvent.setup();
    const empty = snapshot();
    empty.orderLines = empty.orderLines.filter(
      (line) => line.participantId !== GUEST_ID,
    );
    render(
      <OrderTabs
        initialSnapshot={empty}
        saveLine={vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))}
        removeLine={vi.fn()}
        enableRealtime
      />,
    );

    await user.click(screen.getByRole("button", { name: "自訂 珍珠奶茶" }));
    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));
    await act(async () => realtimeMocks.options?.onStatus("locked"));

    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀，1 筆離線變更無法套用",
    );
  });
});
