import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OwnedRoomList } from "./owned-room-list";

const room = {
  id: "10000000-0000-4000-8000-000000000001",
  code: "ABC234",
  status: "recognizing" as const,
  createdAt: "2026-07-24T01:00:00.000Z",
  lastActivityAt: "2026-07-24T03:00:00.000Z",
  expiresAt: "2026-07-25T03:00:00.000Z",
};

describe("OwnedRoomList", () => {
  afterEach(cleanup);

  it("renders a labelled semantic list with status and resume link", () => {
    render(<OwnedRoomList rooms={[room]} unavailable={false} />);

    const region = screen.getByRole("region", { name: "最近的點餐房" });
    const item = within(region).getByRole("listitem");
    expect(item).toHaveTextContent("ABC234");
    expect(item).toHaveTextContent("辨識中");
    expect(within(item).getByRole("link", { name: "回到房間 ABC234" }))
      .toHaveAttribute("href", `/rooms/${room.id}/resume`);
    expect(within(item).getByText(/建立於/u).closest("time"))
      .toHaveAttribute("datetime", room.createdAt);
  });

  it("renders an empty state", () => {
    render(<OwnedRoomList rooms={[]} unavailable={false} />);
    expect(screen.getByText("你還沒有建立可返回的房間。")).toBeVisible();
  });

  it("renders a safe local error without a list", () => {
    render(<OwnedRoomList rooms={[]} unavailable />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "目前無法載入你的房間，請稍後再試。",
    );
    expect(screen.queryByRole("list")).toBeNull();
  });
});
