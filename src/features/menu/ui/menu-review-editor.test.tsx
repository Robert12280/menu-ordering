import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuDraft } from "../domain/menu-draft";
import { MenuReviewEditor } from "./menu-review-editor";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

function initialDraft(withWarning = false): MenuDraft {
  return {
    version: 7,
    categories: [
      {
        id: "20000000-0000-4000-8000-000000000002",
        name: "主餐",
        items: [
          {
            id: "30000000-0000-4000-8000-000000000003",
            name: "牛肉麵",
            description: null,
            basePriceTwd: 180,
            optionGroups: [
              {
                id: "40000000-0000-4000-8000-000000000004",
                name: "加料",
                minSelect: 0,
                maxSelect: 1,
                options: [
                  {
                    id: "50000000-0000-4000-8000-000000000005",
                    name: "加蛋",
                    priceDeltaTwd: 20,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    warnings: withWarning
      ? [
          {
            jobId: "60000000-0000-4000-8000-000000000006",
            index: 0,
            code: "unclear_relationship",
            message: "請確認加蛋是否屬於牛肉麵",
            resolved: false,
          },
        ]
      : [],
  };
}

function renderEditor(
  draft = initialDraft(),
  onPublished = vi.fn(),
) {
  return render(
    <MenuReviewEditor
      roomId={ROOM_ID}
      initialDraft={draft}
      imageUrls={["https://images.test/menu-1"]}
      onPublished={onPublished}
    />,
  );
}

describe("MenuReviewEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("crypto", { randomUUID: vi.fn() });
    vi.stubGlobal("fetch", vi.fn());
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("uses image/menu tabs and keeps validation count and save state accessible", async () => {
    const user = userEvent.setup();
    renderEditor(initialDraft(true));

    expect(screen.getByRole("tab", { name: "菜單編輯" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("1 個待處理問題");
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeDisabled();

    await user.click(screen.getByRole("tab", { name: "原始圖片" }));
    expect(screen.getByRole("img", { name: "菜單原始圖片 1" })).toBeVisible();
  });

  it("adds, deletes, and reorders categories with labelled controls", async () => {
    const user = userEvent.setup();
    vi.mocked(crypto.randomUUID)
      .mockReturnValueOnce("70000000-0000-4000-8000-000000000007")
      .mockReturnValueOnce("80000000-0000-4000-8000-000000000008");
    renderEditor();

    await user.click(screen.getByRole("button", { name: "新增分類" }));
    await user.type(screen.getByLabelText("分類 2 名稱"), "飲料");
    await user.click(screen.getByRole("button", { name: "將分類 飲料往上移" }));

    let categories = screen.getAllByTestId("menu-category");
    expect(within(categories[0]).getByDisplayValue("飲料")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "刪除分類 飲料" }));
    categories = screen.getAllByTestId("menu-category");
    expect(categories).toHaveLength(1);
    expect(within(categories[0]).getByDisplayValue("主餐")).toBeVisible();
  });

  it("adds and removes items, groups, and options", async () => {
    const user = userEvent.setup();
    vi.mocked(crypto.randomUUID)
      .mockReturnValueOnce("70000000-0000-4000-8000-000000000007")
      .mockReturnValueOnce("80000000-0000-4000-8000-000000000008")
      .mockReturnValueOnce("90000000-0000-4000-8000-000000000009");
    renderEditor();

    await user.click(screen.getByRole("button", { name: "在主餐新增品項" }));
    expect(screen.getByLabelText("品項 2 名稱")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "刪除品項 2" }));

    await user.click(
      screen.getByRole("button", { name: "在牛肉麵新增選項群組" }),
    );
    expect(screen.getByLabelText("選項群組 2 名稱")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "刪除選項群組 2" }));

    await user.click(screen.getByRole("button", { name: "在加料新增選項" }));
    expect(screen.getByLabelText("選項 2 名稱")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "刪除選項 2" }));
    expect(screen.queryByLabelText("選項 2 名稱")).not.toBeInTheDocument();
  });

  it("resolves recognition warnings before saving and publishing", async () => {
    const user = userEvent.setup();
    const onPublished = vi.fn();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ draft: { ...initialDraft(true), version: 8 } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inviteToken: "0123456789abcdef0123456789abcdef",
            snapshot: { roomId: ROOM_ID, version: 8, status: "open", categories: [] },
          }),
          { status: 200 },
        ),
      );
    renderEditor(initialDraft(true), onPublished);

    await user.click(
      screen.getByRole("checkbox", {
        name: "已處理：請確認加蛋是否屬於牛肉麵",
      }),
    );
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "發布菜單" }));

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      `/api/rooms/${ROOM_ID}/menu`,
      expect.objectContaining({ method: "PUT" }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      `/api/rooms/${ROOM_ID}/publish`,
      expect.objectContaining({ method: "POST" }),
    );
    expect(window.sessionStorage.getItem(`room:${ROOM_ID}:invite-token`)).toBe(
      "0123456789abcdef0123456789abcdef",
    );
    expect(onPublished).toHaveBeenCalledWith(`/rooms/${ROOM_ID}`);
  });

  it("retains edits and reports a fixed error when save or publish fails", async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "menu_save_failed" } }), {
        status: 500,
      }),
    );
    renderEditor();

    const name = screen.getByLabelText("品項 1 名稱");
    await user.clear(name);
    await user.type(name, "紅燒牛肉麵");
    await user.click(screen.getByRole("button", { name: "儲存草稿" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "儲存失敗，編輯內容仍保留",
    );
    expect(name).toHaveValue("紅燒牛肉麵");
  });
});
