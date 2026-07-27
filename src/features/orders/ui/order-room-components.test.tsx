import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LockOrderDialog } from "./lock-order-dialog";
import { MemberStrip } from "./member-strip";
import { OrderDock } from "./order-dock";
import { OrderLine } from "./order-line";
import { OrderRoomHeader } from "./order-room-header";
import { OrderSyncNotice } from "./order-sync-notice";

afterEach(cleanup);

describe("order room presentation components", () => {
  it("uses text as well as an icon for member presence", () => {
    render(
      <MemberStrip
        members={[
          { id: "guest", nickname: "小美", role: "guest", online: false },
        ]}
        currentParticipantId="guest"
      />,
    );

    expect(screen.getByText("小美（你）")).toBeVisible();
    expect(screen.getByText("離線")).toBeVisible();
  });

  it("opens my order from the persistent dock", async () => {
    const user = userEvent.setup();
    const onOpenMine = vi.fn();
    render(
      <OrderDock quantity={2} amountTwd={144} onOpenMine={onOpenMine} />,
    );

    await user.click(
      screen.getByRole("button", {
        name: "查看我的餐點，2 份，NT$144",
      }),
    );

    expect(onOpenMine).toHaveBeenCalledOnce();
  });

  it("explains that offline changes are queued", () => {
    render(<OrderSyncNotice status="offline" queuedCount={1} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "目前離線，1 筆變更會在恢復連線後同步",
    );
  });

  it("does not claim unapplied changes when a locked room never queued any", () => {
    render(<OrderSyncNotice status="locked" queuedCount={0} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "離線變更無法套用",
    );
  });

  it("explains unapplied changes after a locked replay clears the queue", () => {
    render(
      <OrderSyncNotice
        status="locked"
        queuedCount={0}
        hadDiscardedQueuedChanges
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "點餐已結束，房間目前為唯讀，離線變更無法套用",
    );
  });

  it("renders resolved order details and explicit edit and remove actions", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    render(
      <OrderLine
        lineId="line-1"
        itemName="珍珠奶茶"
        optionNames={["大杯", "少冰"]}
        quantity={2}
        subtotalTwd={144}
        highlighted
        editable
        pending={false}
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    const line = screen.getByTestId("order-line-line-1");
    expect(line).toHaveTextContent("珍珠奶茶");
    expect(line).toHaveTextContent("大杯、少冰");
    expect(line).toHaveAttribute("data-highlighted", "true");

    const edit = within(line).getByRole("button", {
      name: "編輯 珍珠奶茶",
    });
    await user.click(edit);
    expect(onEdit).toHaveBeenCalledWith(edit);

    await user.click(
      within(line).getByRole("button", { name: "移除 珍珠奶茶" }),
    );
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("keeps the lock cancellation as the initial dialog focus", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(
      <LockOrderDialog
        open
        pending={false}
        error={null}
        confirmDisabled={false}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "確認結束點餐" });
    const cancel = within(dialog).getByRole("button", { name: "返回檢查" });
    expect(cancel).toHaveFocus();

    await user.click(
      within(dialog).getByRole("button", { name: "確認結束" }),
    );
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("exposes the host lock action from the room header", async () => {
    const user = userEvent.setup();
    const onOpenLock = vi.fn();
    render(
      <OrderRoomHeader
        memberCount={2}
        canLock
        onOpenLock={onOpenLock}
      />,
    );

    const button = screen.getByRole("button", { name: "結束點餐" });
    await user.click(button);

    expect(screen.getByRole("heading", { name: "點餐房" })).toBeVisible();
    expect(screen.getByText("2 位成員")).toBeVisible();
    expect(onOpenLock).toHaveBeenCalledWith(button);
  });
});
