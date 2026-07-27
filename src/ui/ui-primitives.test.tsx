import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BottomSheet } from "./bottom-sheet";
import { Button, ButtonLink } from "./button";
import { Dialog } from "./dialog";
import { EmptyState } from "./empty-state";
import { Field } from "./field";
import { InlineNotice } from "./inline-notice";
import { Tabs } from "./tabs";

afterEach(cleanup);

describe("UI primitives", () => {
  it("announces pending buttons without allowing a second action", () => {
    render(<Button pending>建立房間</Button>);
    expect(screen.getByRole("button", { name: "建立房間，處理中" }))
      .toBeDisabled();
  });

  it("renders button links and supporting status content", () => {
    render(
      <>
        <ButtonLink href="/rooms/new">建立房間</ButtonLink>
        <InlineNotice tone="success">已儲存</InlineNotice>
        <EmptyState title="尚無訂單">先從菜單挑選餐點。</EmptyState>
      </>,
    );

    expect(screen.getByRole("link", { name: "建立房間" })).toHaveAttribute("href", "/rooms/new");
    expect(screen.getByRole("status")).toHaveTextContent("已儲存");
    expect(screen.getByRole("heading", { name: "尚無訂單" })).toBeVisible();
  });

  it("connects field help and errors to the input", () => {
    render(
      <Field id="nickname" label="暱稱" hint="同桌朋友會看到" error="請輸入暱稱">
        <input id="nickname" />
      </Field>,
    );
    expect(screen.getByLabelText("暱稱")).toHaveAttribute(
      "aria-describedby",
      "nickname-hint nickname-error",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("請輸入暱稱");
  });

  it("moves and selects tabs with arrow keys", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs
        label="點餐檢視"
        value="menu"
        onValueChange={onValueChange}
        items={[
          {
            value: "menu",
            label: "菜單",
            tabId: "order-tab-menu",
            panelId: "order-panel-menu",
          },
          {
            value: "mine",
            label: "我的餐點",
            tabId: "order-tab-mine",
            panelId: "order-panel-mine",
          },
        ]}
      />,
    );
    const menuTab = screen.getByRole("tab", { name: "菜單" });
    menuTab.focus();
    expect(menuTab).toHaveAttribute("id", "order-tab-menu");
    expect(menuTab).toHaveAttribute("aria-controls", "order-panel-menu");
    await user.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenCalledWith("mine");
  });

  it("closes a dialog on Escape and restores trigger focus", async () => {
    const user = userEvent.setup();
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const onClose = vi.fn();
    render(
      <Dialog open title="確認結束點餐" originElement={trigger} onClose={onClose}>
        內容
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it("gives bottom sheets the same accessible dialog contract", () => {
    render(
      <BottomSheet open title="自訂餐點" onClose={vi.fn()}>
        <button type="button">完成</button>
      </BottomSheet>,
    );

    expect(screen.getByRole("dialog", { name: "自訂餐點" })).toHaveClass("bottom-sheet");
  });
});
