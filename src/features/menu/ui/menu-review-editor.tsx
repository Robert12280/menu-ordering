"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  validateMenuDraft,
  type MenuDraft,
  type MenuDraftCategory,
  type MenuDraftItem,
  type MenuDraftOption,
  type MenuDraftOptionGroup,
} from "../domain/menu-draft";

interface MenuReviewEditorProps {
  roomId: string;
  initialDraft: MenuDraft;
  imageUrls: string[];
  onPublished?: (path: string) => void;
}

type SaveState = "idle" | "saving" | "saved" | "publishing";

function moveAt<T>(values: T[], index: number, offset: -1 | 1): T[] {
  const destination = index + offset;
  if (destination < 0 || destination >= values.length) return values;
  const next = [...values];
  [next[index], next[destination]] = [next[destination], next[index]];
  return next;
}

function newItem(): MenuDraftItem {
  return {
    id: crypto.randomUUID(),
    name: "",
    description: null,
    basePriceTwd: 0,
    optionGroups: [],
  };
}

function newGroup(): MenuDraftOptionGroup {
  return {
    id: crypto.randomUUID(),
    name: "",
    minSelect: 0,
    maxSelect: 1,
    options: [],
  };
}

function newOption(): MenuDraftOption {
  return {
    id: crypto.randomUUID(),
    name: "",
    priceDeltaTwd: 0,
  };
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as T | null;
  if (!response.ok || body === null) throw new Error("request_failed");
  return body;
}

export function MenuReviewEditor({
  roomId,
  initialDraft,
  imageUrls,
  onPublished = (path) => window.location.assign(path),
}: MenuReviewEditorProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [activeTab, setActiveTab] = useState<"menu" | "images">("menu");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMessage, setErrorMessage] = useState<string>();
  const [publishedQr, setPublishedQr] = useState<string>();
  const issues = useMemo(() => validateMenuDraft(draft), [draft]);

  function updateCategories(
    updater: (categories: MenuDraftCategory[]) => MenuDraftCategory[],
  ) {
    setDraft((current) => ({
      ...current,
      categories: updater(current.categories),
    }));
    setSaveState("idle");
    setErrorMessage(undefined);
  }

  function updateCategory(
    categoryIndex: number,
    updater: (category: MenuDraftCategory) => MenuDraftCategory,
  ) {
    updateCategories((categories) =>
      categories.map((category, index) =>
        index === categoryIndex ? updater(category) : category,
      ),
    );
  }

  function updateItem(
    categoryIndex: number,
    itemIndex: number,
    updater: (item: MenuDraftItem) => MenuDraftItem,
  ) {
    updateCategory(categoryIndex, (category) => ({
      ...category,
      items: category.items.map((item, index) =>
        index === itemIndex ? updater(item) : item,
      ),
    }));
  }

  function updateGroup(
    categoryIndex: number,
    itemIndex: number,
    groupIndex: number,
    updater: (group: MenuDraftOptionGroup) => MenuDraftOptionGroup,
  ) {
    updateItem(categoryIndex, itemIndex, (item) => ({
      ...item,
      optionGroups: item.optionGroups.map((group, index) =>
        index === groupIndex ? updater(group) : group,
      ),
    }));
  }

  async function saveDraft(): Promise<MenuDraft | null> {
    if (validateMenuDraft(draft).length > 0) {
      setErrorMessage("請先處理所有驗證問題");
      return null;
    }

    setSaveState("saving");
    setErrorMessage(undefined);
    try {
      const response = await fetch(`/api/rooms/${roomId}/menu`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: draft.version,
          categories: draft.categories,
          resolvedWarnings: draft.warnings
            .filter((warning) => warning.resolved)
            .map(({ jobId, index }) => ({ jobId, index })),
        }),
      });
      const body = await responseJson<{ draft: MenuDraft }>(response);
      setDraft(body.draft);
      setSaveState("saved");
      return body.draft;
    } catch {
      setSaveState("idle");
      setErrorMessage("儲存失敗，編輯內容仍保留");
      return null;
    }
  }

  async function publish() {
    if (issues.length > 0 || saveState === "publishing") return;
    const saved = await saveDraft();
    if (!saved) return;

    setSaveState("publishing");
    try {
      const response = await fetch(`/api/rooms/${roomId}/publish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: saved.version }),
      });
      const body = await responseJson<{
        inviteToken: string;
        snapshot: unknown;
      }>(response);
      window.sessionStorage.setItem(
        `room:${roomId}:invite-token`,
        body.inviteToken,
      );
      const inviteUrl = `${window.location.origin}/rooms/${roomId}/join?token=${encodeURIComponent(body.inviteToken)}`;
      const svg = await QRCode.toString(inviteUrl, { type: "svg" });
      setPublishedQr(`data:image/svg+xml,${encodeURIComponent(svg)}`);
      onPublished(`/rooms/${roomId}`);
    } catch {
      setSaveState("saved");
      setErrorMessage("發布失敗，編輯內容仍保留");
    }
  }

  const busy = saveState === "saving" || saveState === "publishing";

  return (
    <section className="menu-review-editor">
      <div role="tablist" aria-label="菜單檢視">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "menu"}
          onClick={() => setActiveTab("menu")}
        >
          菜單編輯
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "images"}
          onClick={() => setActiveTab("images")}
        >
          原始圖片
        </button>
      </div>

      {activeTab === "images" ? (
        <div role="tabpanel" aria-label="原始圖片">
          {imageUrls.map((url, index) => (
            // These are short-lived, host-scoped signed image URLs.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={url} src={url} alt={`菜單原始圖片 ${index + 1}`} />
          ))}
        </div>
      ) : (
        <div role="tabpanel" aria-label="菜單編輯">
          {draft.warnings.length > 0 ? (
            <fieldset>
              <legend>辨識警告</legend>
              {draft.warnings.map((warning) => (
                <label key={`${warning.jobId}:${warning.index}`}>
                  <input
                    type="checkbox"
                    checked={warning.resolved}
                    onChange={(event) => {
                      const resolved = event.currentTarget.checked;
                      setDraft((current) => ({
                        ...current,
                        warnings: current.warnings.map((candidate) =>
                          candidate.jobId === warning.jobId &&
                          candidate.index === warning.index
                            ? { ...candidate, resolved }
                            : candidate,
                        ),
                      }));
                      setSaveState("idle");
                      setErrorMessage(undefined);
                    }}
                  />
                  {`已處理：${warning.message}`}
                </label>
              ))}
            </fieldset>
          ) : null}

          <ol className="menu-editor-categories">
            {draft.categories.map((category, categoryIndex) => (
              <li key={category.id} data-testid="menu-category">
                <label>
                  {`分類 ${categoryIndex + 1} 名稱`}
                  <input
                    value={category.name}
                    onChange={(event) => {
                      const name = event.currentTarget.value;
                      updateCategory(categoryIndex, (current) => ({
                        ...current,
                        name,
                      }));
                    }}
                  />
                </label>
                <button
                  type="button"
                  aria-label={`將分類 ${category.name || categoryIndex + 1}往上移`}
                  disabled={categoryIndex === 0 || busy}
                  onClick={() =>
                    updateCategories((categories) =>
                      moveAt(categories, categoryIndex, -1),
                    )
                  }
                >
                  往上
                </button>
                <button
                  type="button"
                  aria-label={`將分類 ${category.name || categoryIndex + 1}往下移`}
                  disabled={categoryIndex === draft.categories.length - 1 || busy}
                  onClick={() =>
                    updateCategories((categories) =>
                      moveAt(categories, categoryIndex, 1),
                    )
                  }
                >
                  往下
                </button>
                <button
                  type="button"
                  aria-label={`刪除分類 ${category.name || categoryIndex + 1}`}
                  disabled={busy}
                  onClick={() =>
                    updateCategories((categories) =>
                      categories.filter((_, index) => index !== categoryIndex),
                    )
                  }
                >
                  刪除分類
                </button>

                <ol>
                  {category.items.map((item, itemIndex) => (
                    <li key={item.id}>
                      <label>
                        {`品項 ${itemIndex + 1} 名稱`}
                        <input
                          value={item.name}
                          onChange={(event) => {
                            const name = event.currentTarget.value;
                            updateItem(categoryIndex, itemIndex, (current) => ({
                              ...current,
                              name,
                            }));
                          }}
                        />
                      </label>
                      <label>
                        {`品項 ${itemIndex + 1} 價格（TWD 整數）`}
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={item.basePriceTwd}
                          onChange={(event) => {
                            const basePriceTwd = Number(event.currentTarget.value);
                            updateItem(categoryIndex, itemIndex, (current) => ({
                              ...current,
                              basePriceTwd,
                            }));
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`將品項 ${item.name || itemIndex + 1}往上移`}
                        disabled={itemIndex === 0 || busy}
                        onClick={() =>
                          updateCategory(categoryIndex, (current) => ({
                            ...current,
                            items: moveAt(current.items, itemIndex, -1),
                          }))
                        }
                      >
                        往上
                      </button>
                      <button
                        type="button"
                        aria-label={`將品項 ${item.name || itemIndex + 1}往下移`}
                        disabled={itemIndex === category.items.length - 1 || busy}
                        onClick={() =>
                          updateCategory(categoryIndex, (current) => ({
                            ...current,
                            items: moveAt(current.items, itemIndex, 1),
                          }))
                        }
                      >
                        往下
                      </button>
                      <button
                        type="button"
                        aria-label={`刪除品項 ${itemIndex + 1}`}
                        disabled={busy}
                        onClick={() =>
                          updateCategory(categoryIndex, (current) => ({
                            ...current,
                            items: current.items.filter(
                              (_, index) => index !== itemIndex,
                            ),
                          }))
                        }
                      >
                        刪除品項
                      </button>

                      <ol>
                        {item.optionGroups.map((group, groupIndex) => (
                          <li key={group.id}>
                            <label>
                              {`選項群組 ${groupIndex + 1} 名稱`}
                              <input
                                value={group.name}
                                onChange={(event) => {
                                  const name = event.currentTarget.value;
                                  updateGroup(
                                    categoryIndex,
                                    itemIndex,
                                    groupIndex,
                                    (current) => ({
                                      ...current,
                                      name,
                                    }),
                                  );
                                }}
                              />
                            </label>
                            <label>
                              {`選項群組 ${groupIndex + 1} 最少選擇`}
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={group.minSelect}
                                onChange={(event) => {
                                  const minSelect = Number(event.currentTarget.value);
                                  updateGroup(
                                    categoryIndex,
                                    itemIndex,
                                    groupIndex,
                                    (current) => ({
                                      ...current,
                                      minSelect,
                                    }),
                                  );
                                }}
                              />
                            </label>
                            <label>
                              {`選項群組 ${groupIndex + 1} 最多選擇`}
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={group.maxSelect}
                                onChange={(event) => {
                                  const maxSelect = Number(event.currentTarget.value);
                                  updateGroup(
                                    categoryIndex,
                                    itemIndex,
                                    groupIndex,
                                    (current) => ({
                                      ...current,
                                      maxSelect,
                                    }),
                                  );
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              aria-label={`將選項群組 ${group.name || groupIndex + 1}往上移`}
                              disabled={groupIndex === 0 || busy}
                              onClick={() =>
                                updateItem(categoryIndex, itemIndex, (current) => ({
                                  ...current,
                                  optionGroups: moveAt(
                                    current.optionGroups,
                                    groupIndex,
                                    -1,
                                  ),
                                }))
                              }
                            >
                              往上
                            </button>
                            <button
                              type="button"
                              aria-label={`將選項群組 ${group.name || groupIndex + 1}往下移`}
                              disabled={
                                groupIndex === item.optionGroups.length - 1 || busy
                              }
                              onClick={() =>
                                updateItem(categoryIndex, itemIndex, (current) => ({
                                  ...current,
                                  optionGroups: moveAt(
                                    current.optionGroups,
                                    groupIndex,
                                    1,
                                  ),
                                }))
                              }
                            >
                              往下
                            </button>
                            <button
                              type="button"
                              aria-label={`刪除選項群組 ${groupIndex + 1}`}
                              disabled={busy}
                              onClick={() =>
                                updateItem(categoryIndex, itemIndex, (current) => ({
                                  ...current,
                                  optionGroups: current.optionGroups.filter(
                                    (_, index) => index !== groupIndex,
                                  ),
                                }))
                              }
                            >
                              刪除選項群組
                            </button>

                            <ol>
                              {group.options.map((option, optionIndex) => (
                                <li key={option.id}>
                                  <label>
                                    {`選項 ${optionIndex + 1} 名稱`}
                                    <input
                                      value={option.name}
                                      onChange={(event) => {
                                        const name = event.currentTarget.value;
                                        updateGroup(
                                          categoryIndex,
                                          itemIndex,
                                          groupIndex,
                                          (current) => ({
                                            ...current,
                                            options: current.options.map(
                                              (candidate, index) =>
                                                index === optionIndex
                                                  ? {
                                                      ...candidate,
                                                      name,
                                                    }
                                                  : candidate,
                                            ),
                                          }),
                                        );
                                      }}
                                    />
                                  </label>
                                  <label>
                                    {`選項 ${optionIndex + 1} 加價（TWD 整數）`}
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={option.priceDeltaTwd}
                                      onChange={(event) => {
                                        const priceDeltaTwd = Number(
                                          event.currentTarget.value,
                                        );
                                        updateGroup(
                                          categoryIndex,
                                          itemIndex,
                                          groupIndex,
                                          (current) => ({
                                            ...current,
                                            options: current.options.map(
                                              (candidate, index) =>
                                                index === optionIndex
                                                  ? {
                                                      ...candidate,
                                                      priceDeltaTwd,
                                                    }
                                                  : candidate,
                                            ),
                                          }),
                                        );
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    aria-label={`將選項 ${option.name || optionIndex + 1}往上移`}
                                    disabled={optionIndex === 0 || busy}
                                    onClick={() =>
                                      updateGroup(
                                        categoryIndex,
                                        itemIndex,
                                        groupIndex,
                                        (current) => ({
                                          ...current,
                                          options: moveAt(
                                            current.options,
                                            optionIndex,
                                            -1,
                                          ),
                                        }),
                                      )
                                    }
                                  >
                                    往上
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`將選項 ${option.name || optionIndex + 1}往下移`}
                                    disabled={
                                      optionIndex === group.options.length - 1 || busy
                                    }
                                    onClick={() =>
                                      updateGroup(
                                        categoryIndex,
                                        itemIndex,
                                        groupIndex,
                                        (current) => ({
                                          ...current,
                                          options: moveAt(
                                            current.options,
                                            optionIndex,
                                            1,
                                          ),
                                        }),
                                      )
                                    }
                                  >
                                    往下
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`刪除選項 ${optionIndex + 1}`}
                                    disabled={busy}
                                    onClick={() =>
                                      updateGroup(
                                        categoryIndex,
                                        itemIndex,
                                        groupIndex,
                                        (current) => ({
                                          ...current,
                                          options: current.options.filter(
                                            (_, index) => index !== optionIndex,
                                          ),
                                        }),
                                      )
                                    }
                                  >
                                    刪除選項
                                  </button>
                                </li>
                              ))}
                            </ol>
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`在${group.name || `選項群組 ${groupIndex + 1}`}新增選項`}
                              onClick={() =>
                                updateGroup(
                                  categoryIndex,
                                  itemIndex,
                                  groupIndex,
                                  (current) => ({
                                    ...current,
                                    options: [...current.options, newOption()],
                                  }),
                                )
                              }
                            >
                              新增選項
                            </button>
                          </li>
                        ))}
                      </ol>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`在${item.name || `品項 ${itemIndex + 1}`}新增選項群組`}
                        onClick={() =>
                          updateItem(categoryIndex, itemIndex, (current) => ({
                            ...current,
                            optionGroups: [...current.optionGroups, newGroup()],
                          }))
                        }
                      >
                        新增選項群組
                      </button>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`在${category.name || `分類 ${categoryIndex + 1}`}新增品項`}
                  onClick={() =>
                    updateCategory(categoryIndex, (current) => ({
                      ...current,
                      items: [...current.items, newItem()],
                    }))
                  }
                >
                  新增品項
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              updateCategories((categories) => [
                ...categories,
                { id: crypto.randomUUID(), name: "", items: [] },
              ])
            }
          >
            新增分類
          </button>
        </div>
      )}

      <div className="menu-review-sticky-actions">
        <div role="status" aria-live="polite">
          {`${issues.length} 個待處理問題 · ${
            saveState === "saving"
              ? "儲存中"
              : saveState === "saved"
                ? "已儲存"
                : saveState === "publishing"
                  ? "發布中"
                  : "尚未儲存"
          }`}
        </div>
        {issues.length > 0 ? (
          <ul aria-label="驗證問題">
            {issues.map((issue, index) => (
              <li key={`${issue.path}:${issue.code}:${index}`}>
                {issue.message}
              </li>
            ))}
          </ul>
        ) : null}
        {errorMessage ? <p role="alert">{errorMessage}</p> : null}
        <button type="button" disabled={busy} onClick={() => void saveDraft()}>
          儲存草稿
        </button>
        <button
          type="button"
          disabled={issues.length > 0 || busy}
          onClick={() => void publish()}
        >
          發布菜單
        </button>
      </div>

      {publishedQr ? (
        // The QR encodes only the participant invite URL, never host credentials.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={publishedQr} alt="房間邀請 QR Code" />
      ) : null}
    </section>
  );
}
