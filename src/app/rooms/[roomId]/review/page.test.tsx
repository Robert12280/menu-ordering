import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadMenuReview, MenuReviewError, notFound } = vi.hoisted(() => ({
  loadMenuReview: vi.fn(),
  MenuReviewError: class MenuReviewError extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/features/menu/server/review", () => ({
  loadMenuReview,
  MenuReviewError,
}));
vi.mock("next/navigation", () => ({ notFound }));

import ReviewPage from "./page";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

describe("ReviewPage", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("renders the host's review editor", async () => {
    loadMenuReview.mockResolvedValue({
      draft: { version: 2, categories: [], warnings: [] },
      imageUrls: [],
      roomStatus: "reviewing",
    });

    render(
      await ReviewPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
    );

    expect(screen.getByRole("main")).toHaveClass("menu-review-page");
    expect(screen.getByRole("heading", { name: "檢查並發布菜單" })).toBeVisible();
    expect(screen.getByRole("button", { name: "新增分類" })).toBeVisible();
  });

  it("lets an open-room host recover a missing invite token", async () => {
    loadMenuReview.mockResolvedValue({
      draft: { version: 4, categories: [], warnings: [] },
      imageUrls: [],
      roomStatus: "open",
    });

    render(await ReviewPage({ params: Promise.resolve({ roomId: ROOM_ID }) }));

    expect(
      await screen.findByRole("button", { name: "重新產生邀請連結" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeDisabled();
  });

  it.each(["unauthorized", "not_found"])(
    "uses the fixed not-found boundary for %s access",
    async (code) => {
      loadMenuReview.mockRejectedValue(new MenuReviewError(code));

      await expect(
        ReviewPage({ params: Promise.resolve({ roomId: ROOM_ID }) }),
      ).rejects.toThrow("NEXT_NOT_FOUND");
      expect(notFound).toHaveBeenCalledOnce();
    },
  );
});
