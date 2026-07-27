import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { MenuCategoryEditor } from "./menu-category-editor";
import { MenuIssueSummary } from "./menu-issue-summary";
import { MenuItemEditor } from "./menu-item-editor";
import { MenuPublishPanel } from "./menu-publish-panel";

afterEach(cleanup);

it("focuses the field selected from the issue summary", async () => {
  const user = userEvent.setup();
  const onSelectIssue = vi.fn();
  render(
    <MenuIssueSummary
      issues={[
        {
          code: "blank_name",
          path: "categories.0.items.0.name",
          message: "品項名稱不可空白",
        },
      ]}
      onSelectIssue={onSelectIssue}
    />,
  );

  await user.click(
    screen.getByRole("button", { name: /品項名稱不可空白/ }),
  );

  expect(onSelectIssue).toHaveBeenCalledWith(
    expect.objectContaining({ path: "categories.0.items.0.name" }),
  );
});

it("shows the share methods only after publication", () => {
  render(
    <MenuPublishPanel
      phase="published"
      roomCode="ABC234"
      inviteUrl="https://example.test/join/token"
      qrCodeDataUrl="data:image/png;base64,abc"
      pending={false}
      draftValid
      onSave={vi.fn()}
      onPublish={vi.fn()}
      onCopyInvite={vi.fn()}
      onRetryQrCode={vi.fn()}
      onRotateInvite={vi.fn()}
    />,
  );

  expect(screen.getByText("ABC234")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "複製邀請連結" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("img", { name: "房間 ABC234 的邀請 QR code" }),
  ).toBeVisible();
});

it("emits the updated category without replacing its stable id", () => {
  const onChange = vi.fn();
  render(
    <MenuCategoryEditor
      category={{
        id: "category-stable-id",
        name: "主餐",
        items: [],
      }}
      categoryIndex={1}
      disabled={false}
      canMoveUp
      canMoveDown
      onChange={onChange}
      onMove={vi.fn()}
      onRemove={vi.fn()}
    />,
  );

  fireEvent.change(screen.getByLabelText("分類 2 名稱"), {
    target: { value: "飲品" },
  });

  expect(onChange).toHaveBeenCalledWith(1, {
    id: "category-stable-id",
    name: "飲品",
    items: [],
  });
});

it("emits the updated item as one typed node", () => {
  const onChange = vi.fn();
  render(
    <MenuItemEditor
      item={{
        id: "item-stable-id",
        name: "牛肉麵",
        description: null,
        basePriceTwd: 180,
        optionGroups: [],
      }}
      categoryIndex={0}
      itemIndex={0}
      disabled={false}
      canMoveUp={false}
      canMoveDown
      onChange={onChange}
      onMove={vi.fn()}
      onRemove={vi.fn()}
      onAddGroup={vi.fn()}
      onAddOption={vi.fn()}
    />,
  );

  fireEvent.change(screen.getByLabelText("品項 1 價格（TWD 整數）"), {
    target: { value: "200" },
  });

  expect(onChange).toHaveBeenCalledWith(0, 0, {
    id: "item-stable-id",
    name: "牛肉麵",
    description: null,
    basePriceTwd: 200,
    optionGroups: [],
  });
});

it("disables category movement at the first and last boundaries", () => {
  const callbacks = {
    onChange: vi.fn(),
    onMove: vi.fn(),
    onRemove: vi.fn(),
  };
  render(
    <>
      <MenuCategoryEditor
        category={{ id: "first", name: "主餐", items: [] }}
        categoryIndex={0}
        disabled={false}
        canMoveUp={false}
        canMoveDown
        {...callbacks}
      />
      <MenuCategoryEditor
        category={{ id: "last", name: "飲品", items: [] }}
        categoryIndex={1}
        disabled={false}
        canMoveUp
        canMoveDown={false}
        {...callbacks}
      />
    </>,
  );

  expect(
    screen.getByRole("button", { name: "將分類 主餐往上移" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "將分類 主餐往下移" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("button", { name: "將分類 飲品往上移" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("button", { name: "將分類 飲品往下移" }),
  ).toBeDisabled();
});

it("disables item movement at the first and last boundaries", () => {
  const callbacks = {
    onChange: vi.fn(),
    onMove: vi.fn(),
    onRemove: vi.fn(),
    onAddGroup: vi.fn(),
    onAddOption: vi.fn(),
  };
  const item = {
    description: null,
    basePriceTwd: 100,
    optionGroups: [],
  };
  render(
    <>
      <MenuItemEditor
        item={{ ...item, id: "first", name: "牛肉麵" }}
        categoryIndex={0}
        itemIndex={0}
        disabled={false}
        canMoveUp={false}
        canMoveDown
        {...callbacks}
      />
      <MenuItemEditor
        item={{ ...item, id: "last", name: "水餃" }}
        categoryIndex={0}
        itemIndex={1}
        disabled={false}
        canMoveUp
        canMoveDown={false}
        {...callbacks}
      />
    </>,
  );

  expect(
    screen.getByRole("button", { name: "將品項 牛肉麵往上移" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "將品項 牛肉麵往下移" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("button", { name: "將品項 水餃往上移" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("button", { name: "將品項 水餃往下移" }),
  ).toBeDisabled();
});
