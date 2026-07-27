"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import QRCode from "qrcode";
import {
  validateMenuDraft,
  type MenuDraft,
  type MenuDraftCategory,
  type MenuDraftItem,
  type MenuDraftOption,
  type MenuDraftOptionGroup,
  type MenuIssue,
} from "../domain/menu-draft";
import { Button } from "@/ui/button";
import { Tabs } from "@/ui/tabs";
import { MenuCategoryEditor } from "./review/menu-category-editor";
import {
  menuIssueFieldId,
  MenuIssuesProvider,
  MenuIssueSummary,
} from "./review/menu-issue-summary";
import { MenuItemEditor } from "./review/menu-item-editor";
import {
  MenuPublishPanel,
  type MenuPublishPhase,
} from "./review/menu-publish-panel";

interface MenuReviewEditorProps {
  roomId: string;
  initialDraft: MenuDraft;
  imageUrls: string[];
  initiallyPublished?: boolean;
  onPublished?: (path: string) => void;
}

type SaveState =
  | "idle"
  | "saving"
  | "saved"
  | "publishing"
  | "correcting"
  | "rotating";

interface CorrectionImpactLine {
  lineId: string;
  itemName: string;
}

interface PublishedInvite {
  roomId: string;
  inviteToken: string;
  inviteUrl: string;
  qrDataUrl?: string;
  qrFailed?: boolean;
}

const RAW_INVITE_TOKEN_PATTERN = /^[0-9a-f]{32}$/;
const REVIEW_TABS = [
  {
    value: "content",
    label: "菜單編輯",
    tabId: "menu-review-tab-content",
    panelId: "menu-review-panel-content",
  },
  {
    value: "source",
    label: "原始圖片",
    tabId: "menu-review-tab-source",
    panelId: "menu-review-panel-source",
  },
] as const;
const DESKTOP_REVIEW_QUERY = "(min-width: 64rem)";

function subscribeToDesktopReviewViewport(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => undefined;
  }
  const media = window.matchMedia(DESKTOP_REVIEW_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function desktopReviewSnapshot() {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.(DESKTOP_REVIEW_QUERY).matches)
  );
}

function desktopReviewServerSnapshot() {
  return false;
}

function roomInviteStorageKey(roomId: string): string {
  return `room:${roomId}:invite-token`;
}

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
  initiallyPublished = false,
  onPublished = (path) => window.location.assign(path),
}: MenuReviewEditorProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [selectedTab, setSelectedTab] =
    useState<(typeof REVIEW_TABS)[number]["value"]>("content");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMessage, setErrorMessage] = useState<string>();
  const [isPublished, setIsPublished] = useState(initiallyPublished);
  const [publishedInvite, setPublishedInvite] = useState<PublishedInvite>();
  const [pendingCorrection, setPendingCorrection] = useState<
    CorrectionImpactLine[]
  >();
  const [recoveryCheckedRoomId, setRecoveryCheckedRoomId] = useState<
    string | null
  >(initiallyPublished ? null : roomId);
  const isDesktopReview = useSyncExternalStore(
    subscribeToDesktopReviewViewport,
    desktopReviewSnapshot,
    desktopReviewServerSnapshot,
  );
  const issues = useMemo(() => validateMenuDraft(draft), [draft]);
  const activePublishedInvite =
    publishedInvite?.roomId === roomId ? publishedInvite : undefined;
  const tokenRecoveryComplete =
    !initiallyPublished || recoveryCheckedRoomId === roomId;

  useEffect(() => {
    if (!initiallyPublished) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let inviteToken: string | null;
      try {
        inviteToken = window.sessionStorage.getItem(
          roomInviteStorageKey(roomId),
        );
      } catch {
        setRecoveryCheckedRoomId(roomId);
        return;
      }
      if (!inviteToken || !RAW_INVITE_TOKEN_PATTERN.test(inviteToken)) {
        setRecoveryCheckedRoomId(roomId);
        return;
      }

      const inviteUrl = `${window.location.origin}/join/${encodeURIComponent(inviteToken)}`;
      setPublishedInvite({ roomId, inviteToken, inviteUrl });
      setRecoveryCheckedRoomId(roomId);
      void QRCode.toString(inviteUrl, { type: "svg" }).then(
        (svg) => {
          if (cancelled) return;
          setPublishedInvite({
            roomId,
            inviteToken,
            inviteUrl,
            qrDataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
          });
        },
        () => {
          if (cancelled) return;
          setPublishedInvite({
            roomId,
            inviteToken,
            inviteUrl,
            qrFailed: true,
          });
          setErrorMessage("已發布，但 QR Code 產生失敗");
        },
      );
    });

    return () => {
      cancelled = true;
    };
  }, [initiallyPublished, roomId]);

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

  async function correctPublishedMenu(confirmAffectedLineIds: string[] = []) {
    if (validateMenuDraft(draft).length > 0 || saveState === "correcting") {
      return;
    }
    setSaveState("correcting");
    setErrorMessage(undefined);
    try {
      const response = await fetch(`/api/rooms/${roomId}/menu`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: draft.version,
          categories: draft.categories,
          confirmAffectedLineIds,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | {
            draft?: MenuDraft;
            error?: { code?: string };
            impact?: { affectedLines?: CorrectionImpactLine[] };
          }
        | null;
      if (
        response.status === 409 &&
        body?.error?.code === "confirmation_required" &&
        Array.isArray(body.impact?.affectedLines)
      ) {
        setPendingCorrection(body.impact.affectedLines);
        setSaveState("saved");
        return;
      }
      if (!response.ok || !body?.draft) {
        throw new Error("correction_failed");
      }
      setDraft(body.draft);
      setPendingCorrection(undefined);
      setSaveState("saved");
    } catch {
      setSaveState("saved");
      setErrorMessage("菜單修正失敗，編輯內容仍保留");
    }
  }

  async function publish() {
    if (
      issues.length > 0 ||
      saveState === "publishing" ||
      isPublished
    ) {
      return;
    }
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
      setIsPublished(true);
      setSaveState("saved");
      await preparePublishedInvite(body.inviteToken);
    } catch {
      setSaveState("saved");
      setErrorMessage("發布失敗，編輯內容仍保留");
    }
  }

  async function preparePublishedInvite(inviteToken: string) {
    const inviteUrl = `${window.location.origin}/join/${encodeURIComponent(inviteToken)}`;
    setPublishedInvite({ roomId, inviteToken, inviteUrl });
    setRecoveryCheckedRoomId(roomId);
    setErrorMessage(undefined);

    let storageFailed = false;
    try {
      window.sessionStorage.setItem(
        roomInviteStorageKey(roomId),
        inviteToken,
      );
    } catch {
      storageFailed = true;
    }

    try {
      const svg = await QRCode.toString(inviteUrl, { type: "svg" });
      setPublishedInvite({
        roomId,
        inviteToken,
        inviteUrl,
        qrDataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      });
      if (storageFailed) {
        setErrorMessage("已發布，但無法在此瀏覽器保存邀請憑證");
      }
    } catch {
      setPublishedInvite({
        roomId,
        inviteToken,
        inviteUrl,
        qrFailed: true,
      });
      setErrorMessage("已發布，但 QR Code 產生失敗");
    }
  }

  async function retryQrCode() {
    if (!activePublishedInvite) return;
    try {
      const svg = await QRCode.toString(activePublishedInvite.inviteUrl, {
        type: "svg",
      });
      setPublishedInvite({
        ...activePublishedInvite,
        qrDataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
        qrFailed: false,
      });
      setErrorMessage(undefined);
    } catch {
      setErrorMessage("已發布，但 QR Code 產生失敗");
    }
  }

  async function copyInviteLink() {
    if (!activePublishedInvite) return;
    try {
      if (!navigator.clipboard) {
        throw new Error("clipboard_unavailable");
      }
      await navigator.clipboard.writeText(activePublishedInvite.inviteUrl);
      setErrorMessage(undefined);
    } catch {
      setErrorMessage("複製失敗，請手動選取邀請連結");
    }
  }

  async function rotateInvite() {
    if (saveState === "rotating") return;
    setSaveState("rotating");
    setErrorMessage(undefined);
    try {
      const response = await fetch(`/api/rooms/${roomId}/rotate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await responseJson<{ inviteToken: string }>(response);
      setIsPublished(true);
      setSaveState("saved");
      await preparePublishedInvite(body.inviteToken);
    } catch {
      setSaveState("saved");
      setErrorMessage("重新產生邀請連結失敗");
    }
  }

  function focusIssue(issue: MenuIssue) {
    setSelectedTab("content");
    requestAnimationFrame(() => {
      document.getElementById(menuIssueFieldId(issue.path))?.focus();
    });
  }

  const busy =
    saveState === "saving" ||
    saveState === "publishing" ||
    saveState === "correcting" ||
    saveState === "rotating";
  const invitePreparationPending = Boolean(
    activePublishedInvite &&
      !activePublishedInvite.qrDataUrl &&
      !activePublishedInvite.qrFailed,
  );
  const publishPhase: MenuPublishPhase = isPublished
    ? "published"
    : saveState === "saving"
      ? "saving"
      : saveState === "publishing"
        ? "publishing"
        : issues.length === 0
          ? "ready"
          : "editing";
  const saveStatus = isPublished
    ? `${issues.length} 個待處理問題 · 已發布`
    : `${issues.length} 個待處理問題 · ${
        saveState === "saving"
          ? "儲存中"
          : saveState === "saved"
            ? "已儲存"
            : saveState === "publishing"
              ? "發布中"
              : "尚未儲存"
      }`;

  return (
    <MenuIssuesProvider issues={issues}>
      <section className="menu-review-editor">
        <Tabs
          label="菜單檢視"
          value={selectedTab}
          items={REVIEW_TABS}
          onValueChange={setSelectedTab}
        />

        <div className="menu-review-workspace">
          <section
            id="menu-review-panel-source"
            className="menu-review-source menu-review-panel"
            data-active={selectedTab === "source"}
            role={isDesktopReview ? "region" : "tabpanel"}
            aria-labelledby={
              isDesktopReview
                ? "menu-review-source-heading"
                : "menu-review-tab-source"
            }
          >
            <h2 id="menu-review-source-heading">原始圖片</h2>
            <div className="menu-review-images">
              {imageUrls.map((url, index) => (
                // These are short-lived, host-scoped signed image URLs.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt={`菜單原始圖片 ${index + 1}`}
                />
              ))}
            </div>
          </section>

          <div className="menu-review-editor-column">
            <section
              id="menu-review-panel-content"
              className="menu-review-content menu-review-panel"
              data-active={selectedTab === "content"}
              role={isDesktopReview ? "region" : "tabpanel"}
              aria-labelledby={
                isDesktopReview
                  ? "menu-review-content-heading"
                  : "menu-review-tab-content"
              }
            >
              <h2 id="menu-review-content-heading">菜單編輯</h2>
              <fieldset disabled={busy} className="menu-editor-fields">
              <legend className="visually-hidden">菜單欄位</legend>

              {draft.warnings.length > 0 ? (
                <fieldset className="menu-recognition-warnings">
                  <legend>辨識警告</legend>
                  {draft.warnings.map((warning) => {
                    const warningPath = `warnings[${warning.jobId}:${warning.index}]`;
                    return (
                      <label
                        key={`${warning.jobId}:${warning.index}`}
                        htmlFor={menuIssueFieldId(warningPath)}
                      >
                        <input
                          id={menuIssueFieldId(warningPath)}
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
                    );
                  })}
                </fieldset>
              ) : null}

              <ol className="menu-editor-categories">
                {draft.categories.map((category, categoryIndex) => (
                  <li
                    key={category.id}
                    data-testid="menu-category"
                    className="menu-editor-category"
                  >
                    <MenuCategoryEditor
                      category={category}
                      categoryIndex={categoryIndex}
                      disabled={busy}
                      canMoveUp={categoryIndex > 0}
                      canMoveDown={
                        categoryIndex < draft.categories.length - 1
                      }
                      onChange={(index, nextCategory) =>
                        updateCategory(index, () => nextCategory)
                      }
                      onMove={(index, offset) =>
                        updateCategories((categories) =>
                          moveAt(categories, index, offset),
                        )
                      }
                      onRemove={(index) =>
                        updateCategories((categories) =>
                          categories.filter(
                            (_, categoryPosition) =>
                              categoryPosition !== index,
                          ),
                        )
                      }
                    />

                    <ol className="menu-editor-items">
                      {category.items.map((item, itemIndex) => (
                        <li key={item.id}>
                          <MenuItemEditor
                            item={item}
                            categoryIndex={categoryIndex}
                            itemIndex={itemIndex}
                            disabled={busy}
                            canMoveUp={itemIndex > 0}
                            canMoveDown={
                              itemIndex < category.items.length - 1
                            }
                            onChange={(nextCategoryIndex, nextItemIndex, nextItem) =>
                              updateItem(
                                nextCategoryIndex,
                                nextItemIndex,
                                () => nextItem,
                              )
                            }
                            onMove={(
                              nextCategoryIndex,
                              nextItemIndex,
                              offset,
                            ) =>
                              updateCategory(
                                nextCategoryIndex,
                                (current) => ({
                                  ...current,
                                  items: moveAt(
                                    current.items,
                                    nextItemIndex,
                                    offset,
                                  ),
                                }),
                              )
                            }
                            onRemove={(
                              nextCategoryIndex,
                              nextItemIndex,
                            ) =>
                              updateCategory(
                                nextCategoryIndex,
                                (current) => ({
                                  ...current,
                                  items: current.items.filter(
                                    (_, index) =>
                                      index !== nextItemIndex,
                                  ),
                                }),
                              )
                            }
                            onAddGroup={(
                              nextCategoryIndex,
                              nextItemIndex,
                            ) =>
                              updateItem(
                                nextCategoryIndex,
                                nextItemIndex,
                                (current) => ({
                                  ...current,
                                  optionGroups: [
                                    ...current.optionGroups,
                                    newGroup(),
                                  ],
                                }),
                              )
                            }
                            onAddOption={(
                              nextCategoryIndex,
                              nextItemIndex,
                              groupIndex,
                            ) =>
                              updateItem(
                                nextCategoryIndex,
                                nextItemIndex,
                                (current) => ({
                                  ...current,
                                  optionGroups:
                                    current.optionGroups.map(
                                      (group, index) =>
                                        index === groupIndex
                                          ? {
                                              ...group,
                                              options: [
                                                ...group.options,
                                                newOption(),
                                              ],
                                            }
                                          : group,
                                    ),
                                }),
                              )
                            }
                          />
                        </li>
                      ))}
                    </ol>

                    <Button
                      variant="secondary"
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
                    </Button>
                  </li>
                ))}
              </ol>

              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  updateCategories((categories) => [
                    ...categories,
                    {
                      id: crypto.randomUUID(),
                      name: "",
                      items: [],
                    },
                  ])
                }
              >
                新增分類
              </Button>
            </fieldset>
            </section>

            <div className="menu-review-action-rail">
              <div role="status" aria-live="polite">
                {saveStatus}
              </div>

              {issues.length > 0 ? (
                <MenuIssueSummary
                  issues={issues}
                  onSelectIssue={focusIssue}
                />
              ) : null}

              {pendingCorrection ? (
                <section
                  role="alertdialog"
                  aria-label="確認取消受影響點餐"
                  className="menu-correction-dialog"
                >
                  <p>
                    此修正會取消 {pendingCorrection.length} 筆既有點餐。
                  </p>
                  <ul>
                    {pendingCorrection.map((line) => (
                      <li key={line.lineId}>{line.itemName}</li>
                    ))}
                  </ul>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      void correctPublishedMenu(
                        pendingCorrection.map((line) => line.lineId),
                      )
                    }
                  >
                    確認取消 {pendingCorrection.length} 筆點餐並套用
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setPendingCorrection(undefined)}
                  >
                    返回編輯
                  </Button>
                </section>
              ) : null}

              <MenuPublishPanel
                phase={publishPhase}
                inviteUrl={activePublishedInvite?.inviteUrl}
                qrCodeDataUrl={activePublishedInvite?.qrDataUrl}
                pending={
                  busy ||
                  invitePreparationPending ||
                  (isPublished && !tokenRecoveryComplete)
                }
                draftValid={issues.length === 0}
                error={errorMessage}
                onSave={() =>
                  void (isPublished
                    ? correctPublishedMenu()
                    : saveDraft())
                }
                onPublish={() => void publish()}
                onCopyInvite={() => void copyInviteLink()}
                onRetryQrCode={() => void retryQrCode()}
                onRotateInvite={() => void rotateInvite()}
              />

              {isPublished && activePublishedInvite ? (
                <Button
                  variant="secondary"
                  onClick={() => onPublished(`/rooms/${roomId}`)}
                >
                  前往房間
                </Button>
              ) : null}

              {isPublished &&
              !activePublishedInvite &&
              !tokenRecoveryComplete ? (
                <p aria-live="polite">正在復原邀請連結…</p>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </MenuIssuesProvider>
  );
}
