import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import PrivacyPage from "./page";

it("discloses the 24-hour lifecycle, cleanup window, and OpenAI retention caveat accurately", () => {
  render(<PrivacyPage />);

  expect(screen.getByRole("heading", { name: "隱私說明" })).toBeVisible();
  expect(
    screen.getByText(/房間資料會在鎖定後或最後活動後 24 小時內保留/u),
  ).toBeVisible();
  expect(
    screen.getByText(/系統會在到期後兩小時內完成清理/u),
  ).toBeVisible();
  expect(
    screen.getByText(/OpenAI 的濫用監控內容在未啟用 Zero Data Retention 時，最多可能保留 30 天/u),
  ).toBeVisible();
  expect(screen.getByText(/我們送往 OpenAI 的請求固定使用/u)).toBeVisible();
  expect(screen.getByText("store: false")).toBeVisible();
  expect(screen.queryByText(/預設啟用.*Zero Data Retention/u)).toBeNull();
  expect(screen.queryByText(/預設.*ZDR/u)).toBeNull();
});
