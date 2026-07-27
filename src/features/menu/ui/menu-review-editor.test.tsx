import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuDraft } from "../domain/menu-draft";

const { qrToString } = vi.hoisted(() => ({ qrToString: vi.fn() }));
vi.mock("qrcode", () => ({ default: { toString: qrToString } }));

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
  initiallyPublished = false,
) {
  return render(
    <MenuReviewEditor
      roomId={ROOM_ID}
      initialDraft={draft}
      imageUrls={["https://images.test/menu-1"]}
      onPublished={onPublished}
      initiallyPublished={initiallyPublished}
    />,
  );
}

function useDesktopViewport() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 64rem)",
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe("MenuReviewEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("crypto", { randomUUID: vi.fn() });
    vi.stubGlobal("fetch", vi.fn());
    qrToString.mockResolvedValue("<svg>qr</svg>");
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("connects each mobile tab to one labelled tabpanel", async () => {
    const user = userEvent.setup();
    renderEditor(initialDraft(true));

    const contentTab = screen.getByRole("tab", { name: "菜單編輯" });
    const sourceTab = screen.getByRole("tab", { name: "原始圖片" });
    const contentPanel = screen.getByRole("tabpanel", { name: "菜單編輯" });
    const sourcePanel = screen.getByRole("tabpanel", { name: "原始圖片" });
    expect(contentTab).toHaveAttribute("id", "menu-review-tab-content");
    expect(contentTab).toHaveAttribute(
      "aria-controls",
      "menu-review-panel-content",
    );
    expect(contentPanel).toHaveAttribute("id", "menu-review-panel-content");
    expect(contentPanel).toHaveAttribute(
      "aria-labelledby",
      "menu-review-tab-content",
    );
    expect(sourceTab).toHaveAttribute("id", "menu-review-tab-source");
    expect(sourceTab).toHaveAttribute(
      "aria-controls",
      "menu-review-panel-source",
    );
    expect(sourcePanel).toHaveAttribute("id", "menu-review-panel-source");
    expect(sourcePanel).toHaveAttribute(
      "aria-labelledby",
      "menu-review-tab-source",
    );
    expect(contentTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("status")).toHaveTextContent("1 個待處理問題");
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeDisabled();

    await user.click(sourceTab);
    expect(screen.getByRole("img", { name: "菜單原始圖片 1" })).toBeVisible();

    await user.keyboard("{ArrowLeft}");
    expect(contentTab).toHaveFocus();
    expect(contentPanel).toHaveAttribute("data-active", "true");
  });

  it("uses labelled regions instead of orphaned tabpanels in the desktop two-column view", () => {
    useDesktopViewport();
    renderEditor();

    expect(screen.queryAllByRole("tabpanel")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "原始圖片" })).toHaveAttribute(
      "aria-labelledby",
      "menu-review-source-heading",
    );
    expect(screen.getByRole("region", { name: "菜單編輯" })).toHaveAttribute(
      "aria-labelledby",
      "menu-review-content-heading",
    );
  });

  it("switches to menu content before focusing a selected issue", async () => {
    const user = userEvent.setup();
    const draft = initialDraft();
    draft.categories[0]!.items[0]!.name = "";
    renderEditor(draft);

    await user.click(screen.getByRole("tab", { name: "原始圖片" }));
    await user.click(
      screen.getByRole("button", { name: "品項名稱不可空白" }),
    );

    expect(screen.getByRole("tab", { name: "菜單編輯" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("品項 1 名稱")).toHaveFocus(),
    );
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
    expect(onPublished).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("已發布");
    expect(
      (screen.getByLabelText("邀請連結") as HTMLInputElement).value,
    ).toBe(
      `${window.location.origin}/join/0123456789abcdef0123456789abcdef`,
    );
    expect(screen.getByRole("img", { name: "房間邀請 QR Code" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "前往房間" }));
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

  it("keeps an empty price empty, marks it invalid, and never saves it as zero", async () => {
    const user = userEvent.setup();
    renderEditor();
    const price = screen.getByLabelText("品項 1 價格（TWD 整數）");

    await user.clear(price);

    expect(price).toHaveValue(null);
    expect(price).toHaveAttribute("aria-invalid", "true");
    expect(price).toHaveAttribute("aria-describedby");
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "儲存草稿" }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("edits and saves the item description", async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ draft: { ...initialDraft(), version: 8 } }), {
        status: 200,
      }),
    );
    renderEditor();

    await user.type(screen.getByLabelText("品項 1 說明"), "每日限量");
    await user.click(screen.getByRole("button", { name: "儲存草稿" }));

    const request = vi.mocked(fetch).mock.calls[0][1];
    const body = JSON.parse(String(request?.body));
    expect(body.categories[0].items[0].description).toBe("每日限量");
  });

  it("keeps the published link recoverable when storage and QR rendering fail", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    qrToString
      .mockRejectedValueOnce(new Error("qr unavailable"))
      .mockResolvedValueOnce("<svg>retried</svg>");
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ draft: { ...initialDraft(), version: 8 } })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inviteToken: "0123456789abcdef0123456789abcdef",
            snapshot: {
              schemaVersion: 1,
              roomId: ROOM_ID,
              version: 8,
              status: "open",
              categories: [],
            },
          }),
        ),
      );
    renderEditor();

    await user.click(screen.getByRole("button", { name: "發布菜單" }));

    expect(screen.getByRole("status")).toHaveTextContent("已發布");
    expect(
      (screen.getByLabelText("邀請連結") as HTMLInputElement).value,
    ).toContain("0123456789abcdef");
    expect(screen.getByRole("button", { name: "發布菜單" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "已發布，但 QR Code 產生失敗",
    );
    await user.click(screen.getByRole("button", { name: "重試 QR Code" }));
    expect(
      await screen.findByRole("img", { name: "房間邀請 QR Code" }),
    ).toBeVisible();
  });

  it("rotates a missing invite token for an already-published host room", async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({ inviteToken: "fedcba9876543210fedcba9876543210" }),
      ),
    );
    renderEditor(initialDraft(), vi.fn(), true);

    expect(screen.getByRole("status")).toHaveTextContent("已發布");
    await user.click(
      await screen.findByRole("button", { name: "重新產生邀請連結" }),
    );

    expect(fetch).toHaveBeenCalledWith(
      `/api/rooms/${ROOM_ID}/rotate`,
      expect.objectContaining({ method: "POST" }),
    );
    expect(
      (await screen.findByLabelText("邀請連結") as HTMLInputElement).value,
    ).toContain("fedcba9876543210");
    expect(window.sessionStorage.getItem(`room:${ROOM_ID}:invite-token`)).toBe(
      "fedcba9876543210fedcba9876543210",
    );
  });

  it("sends published menu edits through the correction entrypoint", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          outcome: "corrected",
          roomVersion: 9,
          draft: { ...initialDraft(), version: 8 },
          impact: { affectedLines: [] },
        }),
      ),
    );
    renderEditor(initialDraft(), vi.fn(), true);

    const name = screen.getByLabelText("品項 1 名稱");
    await user.clear(name);
    await user.type(name, "紅燒牛肉麵");
    await user.click(screen.getByRole("button", { name: "套用菜單修正" }));

    expect(fetch).toHaveBeenCalledWith(
      `/api/rooms/${ROOM_ID}/menu`,
      expect.objectContaining({ method: "PATCH" }),
    );
    const request = vi.mocked(fetch).mock.calls[0][1];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      expectedVersion: 7,
      confirmAffectedLineIds: [],
    });
    expect(screen.getByRole("status")).toHaveTextContent("已發布");
  });

  it("disables published correction until the draft is valid again", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    renderEditor(initialDraft(), vi.fn(), true);

    await screen.findByRole("img", { name: "房間邀請 QR Code" });
    const correction = screen.getByRole("button", {
      name: "套用菜單修正",
    });
    const name = screen.getByLabelText("品項 1 名稱");
    expect(correction).toBeEnabled();

    await user.clear(name);
    expect(correction).toBeDisabled();

    await user.type(name, "紅燒牛肉麵");
    expect(correction).toBeEnabled();
  });

  it("shows a fresh cancellation preview and retries with the exact affected lines", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    const impact = {
      affectedLines: [
        {
          lineId: "70000000-0000-4000-8000-000000000007",
          participantId: "80000000-0000-4000-8000-000000000008",
          itemId: "30000000-0000-4000-8000-000000000003",
          itemName: "牛肉麵",
          kind: "order_cancelled",
          previousUnitPriceTwd: 180,
          unitPriceTwd: null,
        },
      ],
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: "confirmation_required" },
            impact,
          }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            outcome: "corrected",
            roomVersion: 9,
            draft: { version: 8, categories: [], warnings: [] },
            impact,
          }),
        ),
      );
    renderEditor(initialDraft(), vi.fn(), true);

    await user.click(screen.getByRole("button", { name: "刪除品項 1" }));
    await user.click(screen.getByRole("button", { name: "套用菜單修正" }));

    expect(screen.getByRole("alertdialog", { name: "確認取消受影響點餐" })).toBeVisible();
    expect(screen.getByText("牛肉麵")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "確認取消 1 筆點餐並套用" }),
    );

    const retry = vi.mocked(fetch).mock.calls[1][1];
    expect(JSON.parse(String(retry?.body)).confirmAffectedLineIds).toEqual([
      "70000000-0000-4000-8000-000000000007",
    ]);
  });

  it("recovers a valid room-scoped session token without rotating it", async () => {
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );

    renderEditor(initialDraft(), vi.fn(), true);

    expect(
      (await screen.findByLabelText("邀請連結") as HTMLInputElement).value,
    ).toBe(
      `${window.location.origin}/join/0123456789abcdef0123456789abcdef`,
    );
    expect(
      await screen.findByRole("img", { name: "房間邀請 QR Code" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "重新產生邀請連結" }),
    ).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a recovered invite link visible when QR rendering fails", async () => {
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    qrToString.mockRejectedValueOnce(new Error("qr unavailable"));

    renderEditor(initialDraft(), vi.fn(), true);

    expect(
      (await screen.findByLabelText("邀請連結") as HTMLInputElement).value,
    ).toContain("0123456789abcdef0123456789abcdef");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "已發布，但 QR Code 產生失敗",
    );
    expect(
      screen.queryByRole("button", { name: "重新產生邀請連結" }),
    ).not.toBeInTheDocument();
  });

  it("never recovers an invalid token or a token scoped to another room", async () => {
    const otherRoomId = "20000000-0000-4000-8000-000000000002";
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "not-a-raw-token",
    );
    window.sessionStorage.setItem(
      `room:${otherRoomId}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    const getItem = vi.spyOn(Storage.prototype, "getItem");

    renderEditor(initialDraft(), vi.fn(), true);

    expect(
      await screen.findByRole("button", { name: "重新產生邀請連結" }),
    ).toBeVisible();
    expect(getItem).toHaveBeenCalledWith(`room:${ROOM_ID}:invite-token`);
    expect(screen.queryByLabelText("邀請連結")).not.toBeInTheDocument();
    expect(qrToString).not.toHaveBeenCalled();
  });

  it("drops a recovered token when the editor switches rooms", async () => {
    const otherRoomId = "20000000-0000-4000-8000-000000000002";
    window.sessionStorage.setItem(
      `room:${ROOM_ID}:invite-token`,
      "0123456789abcdef0123456789abcdef",
    );
    const view = render(
      <MenuReviewEditor
        roomId={ROOM_ID}
        initialDraft={initialDraft()}
        imageUrls={[]}
        initiallyPublished
      />,
    );
    expect(await screen.findByLabelText("邀請連結")).toBeVisible();

    view.rerender(
      <MenuReviewEditor
        roomId={otherRoomId}
        initialDraft={initialDraft()}
        imageUrls={[]}
        initiallyPublished
      />,
    );

    expect(
      await screen.findByRole("button", { name: "重新產生邀請連結" }),
    ).toBeVisible();
    expect(screen.queryByLabelText("邀請連結")).not.toBeInTheDocument();
  });

  it("offers rotation when room-scoped session storage cannot be read", async () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("storage unavailable");
      });

    renderEditor(initialDraft(), vi.fn(), true);

    expect(
      await screen.findByRole("button", { name: "重新產生邀請連結" }),
    ).toBeVisible();
    expect(getItem).toHaveBeenCalledWith(`room:${ROOM_ID}:invite-token`);
    expect(screen.queryByLabelText("邀請連結")).not.toBeInTheDocument();
  });

  it("connects blank core-field errors to accessible descriptions", async () => {
    const user = userEvent.setup();
    renderEditor();
    const name = screen.getByLabelText("品項 1 名稱");

    await user.clear(name);

    expect(name).toHaveAttribute("aria-invalid", "true");
    const descriptionId = name.getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)).toHaveTextContent(
      "品項名稱不可空白",
    );
  });
});
