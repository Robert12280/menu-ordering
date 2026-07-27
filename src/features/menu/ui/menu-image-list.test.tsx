import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MenuImageList } from "./menu-image-list";

it("保留預覽空間並提供可存取的排序與移除控制", () => {
  const file = new File(["menu"], "正面.png", { type: "image/png" });

  render(
    <MenuImageList
      images={[{ id: "image-1", file, previewUrl: "blob:front" }]}
      disabled={false}
      onMove={vi.fn()}
      onRemove={vi.fn()}
    />,
  );

  expect(screen.getByRole("img", { name: "正面.png 預覽" })).toHaveAttribute(
    "width",
    "240",
  );
  expect(screen.getByRole("img", { name: "正面.png 預覽" })).toHaveAttribute(
    "height",
    "320",
  );
  expect(
    screen.getByRole("button", { name: "將 正面.png 往前移" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "將 正面.png 往後移" }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "移除 正面.png" })).toBeEnabled();
});
