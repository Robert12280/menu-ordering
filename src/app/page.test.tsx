import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import HomePage from "./page";

it("offers menu upload as the primary action", () => {
  render(<HomePage />);
  expect(screen.getByRole("heading", { name: "一起點餐，不再漏單" })).toBeVisible();
  expect(screen.getByRole("link", { name: "拍攝或上傳菜單" })).toHaveAttribute("href", "/rooms/new");
  expect(screen.getByRole("link", { name: "隱私說明" })).toHaveAttribute("href", "/privacy");
});
