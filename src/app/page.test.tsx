import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listOwnedRooms } = vi.hoisted(() => ({ listOwnedRooms: vi.fn() }));
vi.mock("@/features/rooms/server/owned-rooms", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/features/rooms/server/owned-rooms")
  >();
  return { ...actual, listOwnedRooms };
});

import { OwnedRoomAccessError } from "@/features/rooms/server/owned-rooms";
import HomePage from "./page";

describe("HomePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listOwnedRooms.mockResolvedValue([]);
  });

  afterEach(cleanup);

  it("keeps the primary actions and shows the empty room state", async () => {
    render(await HomePage());

    expect(screen.getByRole("heading", { name: "一起點餐，不再漏單" }))
      .toBeVisible();
    expect(screen.getByRole("link", { name: "拍攝或上傳菜單" }))
      .toHaveAttribute("href", "/rooms/new");
    expect(screen.getByText("你還沒有建立可返回的房間。")).toBeVisible();
  });

  it("renders rooms returned by the host-scoped query", async () => {
    listOwnedRooms.mockResolvedValue([{
      id: "10000000-0000-4000-8000-000000000001",
      code: "ABC234",
      status: "open",
      createdAt: "2026-07-24T01:00:00.000Z",
      lastActivityAt: "2026-07-24T03:00:00.000Z",
      expiresAt: "2026-07-25T03:00:00.000Z",
    }]);

    render(await HomePage());

    expect(screen.getByText("房間 ABC234")).toBeVisible();
    expect(screen.getByText("開放點餐")).toBeVisible();
  });

  it("keeps creation available when the room query fails", async () => {
    listOwnedRooms.mockRejectedValue(new OwnedRoomAccessError("query_failed"));

    render(await HomePage());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "目前無法載入你的房間，請稍後再試。",
    );
    expect(screen.getByRole("link", { name: "拍攝或上傳菜單" }))
      .toBeVisible();
    expect(screen.queryByText("query_failed")).toBeNull();
  });

  it("rethrows room access errors other than query failures", async () => {
    const error = new OwnedRoomAccessError("not_found");
    listOwnedRooms.mockRejectedValue(error);

    await expect(HomePage()).rejects.toBe(error);
  });

  it("rethrows unexpected room query errors", async () => {
    const error = new Error("programmer bug");
    listOwnedRooms.mockRejectedValue(error);

    await expect(HomePage()).rejects.toBe(error);
  });
});
