import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import NewRoomPage from "./page";

it("presents the menu image upload workflow", () => {
  render(<NewRoomPage />);
  expect(
    screen.getByRole("heading", { name: "上傳菜單照片" }),
  ).toBeVisible();
  expect(screen.getByLabelText("選擇菜單圖片")).toBeVisible();
});
