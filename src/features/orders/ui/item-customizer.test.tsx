import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "@/features/menu/domain/menu-snapshot";
import type { OrderLineView } from "@/features/orders/domain/order";
import { ItemCustomizer } from "./item-customizer";

const item: MenuItem = {
  id: "40000000-0000-4000-8000-000000000004",
  name: "招牌奶茶",
  description: "每日現煮",
  basePriceTwd: 60,
  position: 0,
  optionGroups: [
    {
      id: "50000000-0000-4000-8000-000000000005",
      name: "容量",
      minSelect: 1,
      maxSelect: 1,
      position: 0,
      options: [
        { id: "60000000-0000-4000-8000-000000000006", name: "中杯", priceDeltaTwd: 0, position: 0 },
        { id: "70000000-0000-4000-8000-000000000007", name: "大杯", priceDeltaTwd: 15, position: 1 },
      ],
    },
    {
      id: "80000000-0000-4000-8000-000000000008",
      name: "加料",
      minSelect: 1,
      maxSelect: 2,
      position: 1,
      options: [
        { id: "90000000-0000-4000-8000-000000000009", name: "珍珠", priceDeltaTwd: 10, position: 0 },
        { id: "a0000000-0000-4000-8000-00000000000a", name: "椰果", priceDeltaTwd: 5, position: 1 },
      ],
    },
  ],
};

const existingLine: OrderLineView = {
  id: "b0000000-0000-4000-8000-00000000000b",
  participantId: "20000000-0000-4000-8000-000000000002",
  itemId: item.id,
  selectedOptions: [
    { groupId: item.optionGroups[0].id, optionId: item.optionGroups[0].options[1].id },
    { groupId: item.optionGroups[1].id, optionId: item.optionGroups[1].options[0].id },
  ],
  quantity: 2,
  unitPriceTwd: 85,
  version: 3,
};

afterEach(cleanup);

describe("ItemCustomizer", () => {
  it("uses native controls, reports required groups, and previews unit price", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<ItemCustomizer item={item} originElement={null} onClose={vi.fn()} onSubmit={onSubmit} />);

    expect(screen.getByLabelText("中杯")).toHaveAttribute("type", "radio");
    expect(screen.getByLabelText("珍珠")).toHaveAttribute("type", "checkbox");
    expect(screen.getByText("容量為必選，請選擇 1 項")).toBeVisible();
    expect(screen.getByText("加料為必選，請至少選擇 1 項")).toBeVisible();
    expect(screen.getByRole("button", { name: "加入我的點餐" })).toBeDisabled();

    await user.click(screen.getByLabelText("大杯"));
    await user.click(screen.getByLabelText("珍珠"));

    expect(screen.getByRole("dialog", { name: "自訂招牌奶茶" }))
      .toHaveClass("bottom-sheet");
    expect(screen.getByText("單價 NT$85")).toBeVisible();
    expect(screen.getByText("本次小計 NT$85")).toBeVisible();
    await user.click(screen.getByLabelText("中杯"));
    expect(screen.getByText("單價 NT$70")).toBeVisible();
    await user.click(screen.getByLabelText("大杯"));
    expect(screen.getByRole("button", { name: "加入我的點餐" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));
    expect(onSubmit).toHaveBeenCalledWith({
      selectedOptions: [
        { groupId: "50000000-0000-4000-8000-000000000005", optionId: "70000000-0000-4000-8000-000000000007" },
        { groupId: "80000000-0000-4000-8000-000000000008", optionId: "90000000-0000-4000-8000-000000000009" },
      ],
      quantity: 1,
    });
  });

  it("keeps quantity between 1 and 99", async () => {
    const user = userEvent.setup();
    render(<ItemCustomizer item={{ ...item, optionGroups: [] }} originElement={null} onClose={vi.fn()} onSubmit={vi.fn()} />);

    const quantity = screen.getByRole("spinbutton", { name: "數量" });
    const decrease = screen.getByRole("button", { name: "減少數量" });
    const increase = screen.getByRole("button", { name: "增加數量" });
    expect(quantity).toHaveValue(1);
    expect(decrease).toBeDisabled();

    for (let count = 1; count < 99; count += 1) await user.click(increase);

    expect(quantity).toHaveValue(99);
    expect(increase).toBeDisabled();
    await user.click(decrease);
    expect(quantity).toHaveValue(98);
  });

  it("allows an optional single-choice group to return to no selection", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const optionalItem: MenuItem = {
      ...item,
      optionGroups: [
        {
          ...item.optionGroups[0],
          name: "溫度",
          minSelect: 0,
        },
      ],
    };
    render(
      <ItemCustomizer
        item={optionalItem}
        originElement={null}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    await user.click(screen.getByRole("radio", { name: "大杯" }));
    expect(screen.getByRole("radio", { name: "大杯" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "不選擇溫度" }));
    expect(screen.getByRole("radio", { name: "不選擇溫度" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "大杯" })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "加入我的點餐" }));

    expect(onSubmit).toHaveBeenCalledWith({ selectedOptions: [], quantity: 1 });
  });

  it("locks option controls when customizing an existing line", () => {
    render(
      <ItemCustomizer
        item={item}
        initialLine={existingLine}
        originElement={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByText("選項已鎖定，請刪除後重選")).toBeVisible();
    expect(screen.getByRole("radio", { name: "大杯" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "珍珠" })).toBeChecked();
    for (const control of screen.getAllByRole("radio")) expect(control).toBeDisabled();
    for (const control of screen.getAllByRole("checkbox")) expect(control).toBeDisabled();
    expect(screen.getByRole("button", { name: "增加數量" })).toBeEnabled();
  });

  it("submits an existing line's original options with its updated quantity", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <ItemCustomizer
        item={item}
        initialLine={existingLine}
        originElement={null}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    await user.click(screen.getByRole("radio", { name: "中杯" }));
    await user.click(screen.getByRole("checkbox", { name: "椰果" }));
    await user.click(screen.getByRole("button", { name: "增加數量" }));
    await user.click(screen.getByRole("button", { name: "更新我的點餐" }));

    expect(onSubmit).toHaveBeenCalledWith({
      selectedOptions: existingLine.selectedOptions,
      quantity: 3,
    });
  });

  it("traps focus, closes on Escape, and restores the item-card focus", async () => {
    const user = userEvent.setup();
    const origin = document.createElement("button");
    origin.textContent = "招牌奶茶";
    document.body.append(origin);
    origin.focus();
    const onClose = vi.fn();
    render(<ItemCustomizer item={{ ...item, optionGroups: [] }} originElement={origin} onClose={onClose} onSubmit={vi.fn()} />);

    const sheet = screen.getByRole("dialog", { name: "自訂招牌奶茶" });
    expect(within(sheet).getByRole("button", { name: "關閉" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(origin).toHaveFocus();
    origin.remove();
  });
});
