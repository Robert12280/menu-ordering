# Full Product UI/UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 將整個協作點餐產品改造成親切熱鬧、手機優先且首次使用者無需教學即可完成任務的統一 UI／UX。

**Architecture:** 保留既有 Next.js Server Components、Server Actions、API、Supabase Realtime、快照版本及離線 outbox；新增語意化設計 token 與小型共用 UI 元件，並把過大的上傳、校對和共同點餐元件按責任拆分。容器元件持有資料與副作用，展示元件只透過型別明確的 props 接收狀態和回報使用者意圖。

**Tech Stack:** Next.js 16 App Router、React 19、TypeScript、原生 CSS、`next/font/google`、Phosphor Icons、Vitest、Testing Library、Playwright。

## Global Constraints

- 既有產品功能、資料契約、權限規則、即時同步、離線佇列、鎖單及房間清理流程不得改變。
- 產品文字使用繁體中文；主要字體為 `Noto Sans TC`。
- 每個主要畫面只能有一個視覺上明確的主要行動。
- 一般文字對比至少 4.5:1，大型文字及非文字 UI 至少 3:1。
- 所有觸控目標至少 44×44px，且固定元素不得遮擋內容或安全區域。
- 互動回饋需在 100ms 內出現；微互動維持 150–250ms，只動畫化 `transform` 與 `opacity`。
- 必須支援深淺色、鍵盤、螢幕閱讀器、文字縮放及 `prefers-reduced-motion`。
- 不以顏色單獨表達狀態，不使用 emoji 作為結構圖示。
- 375px 及手機橫向不得出現整頁水平捲動。
- 不新增付款、拆帳、餐廳後台、永久會員、原生 App 或推播功能。
- 每項工作均採 TDD：先建立會失敗的行為測試，再完成最小實作，最後執行相關回歸測試。

---

## File Structure

新增的設計基礎：

- `src/app/styles/tokens.css`：顏色、字級、間距、圓角、陰影、圖示、動效及 z-index token。
- `src/app/styles/base.css`：reset、頁面背景、排版、焦點、減少動態及通用容器。
- `src/app/styles/primitives.css`：按鈕、欄位、卡片、徽章、提示、分頁、對話框及底部面板。
- `src/app/styles/flows.css`：首頁、上傳、校對、共同點餐、結算及響應式配置。
- `src/ui/button.tsx`：按鈕／連結的視覺層級與載入狀態。
- `src/ui/field.tsx`：標籤、提示、錯誤及 `aria-describedby`。
- `src/ui/inline-notice.tsx`：資訊、成功、警告及錯誤狀態。
- `src/ui/empty-state.tsx`：空資料與可恢復錯誤。
- `src/ui/tabs.tsx`：可重用的 roving-tabindex 分頁。
- `src/ui/dialog.tsx`：桌面對話框與共用焦點管理。
- `src/ui/bottom-sheet.tsx`：手機底部面板，共用對話框語意及焦點管理。
- `src/ui/ui-primitives.test.tsx`：共用元件的語意、鍵盤與狀態測試。

主辦人流程拆分：

- `src/features/menu/ui/menu-image-list.tsx`：已選圖片預覽、排序與移除。
- `src/features/menu/ui/recognition-progress-list.tsx`：逐頁辨識狀態及整體進度。
- `src/features/menu/ui/review/menu-issue-summary.tsx`：校對問題摘要與欄位跳轉。
- `src/features/menu/ui/review/menu-category-editor.tsx`：單一分類及其品項編輯。
- `src/features/menu/ui/review/menu-item-editor.tsx`：單一品項及選項群組編輯。
- `src/features/menu/ui/review/menu-publish-panel.tsx`：儲存、發布、QR code、房間代碼與邀請連結。

共同點餐拆分：

- `src/features/orders/ui/order-room-header.tsx`：房間標題、成員數及主辦人結束點餐入口。
- `src/features/orders/ui/member-strip.tsx`：成員在線及目前使用者狀態。
- `src/features/orders/ui/order-sync-notice.tsx`：同步中、離線排隊及鎖定狀態。
- `src/features/orders/ui/order-line.tsx`：訂單列及編輯／移除操作。
- `src/features/orders/ui/order-dock.tsx`：手機底部我的份數／金額與分頁捷徑。
- `src/features/orders/ui/lock-order-dialog.tsx`：結束點餐確認及錯誤回饋。

既有資料與副作用仍留在：

- `src/features/menu/ui/menu-upload-form.tsx`
- `src/features/menu/ui/menu-review-editor.tsx`
- `src/features/orders/ui/order-tabs.tsx`
- `src/features/orders/ui/item-customizer.tsx`

---

### Task 1: 建立設計 token、字體及共用 UI 元件

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `src/app/layout.tsx`
- Modify: `src/app/globals.css`
- Create: `src/app/styles/tokens.css`
- Create: `src/app/styles/base.css`
- Create: `src/app/styles/primitives.css`
- Create: `src/ui/button.tsx`
- Create: `src/ui/field.tsx`
- Create: `src/ui/inline-notice.tsx`
- Create: `src/ui/empty-state.tsx`
- Create: `src/ui/tabs.tsx`
- Create: `src/ui/dialog.tsx`
- Create: `src/ui/bottom-sheet.tsx`
- Create: `src/ui/ui-primitives.test.tsx`

**Interfaces:**
- Produces: `Button`, `ButtonLink`, `Field`, `InlineNotice`, `EmptyState`, `Tabs`, `Dialog`, `BottomSheet`。
- Produces: `ButtonProps` with `variant: "primary" | "secondary" | "text" | "danger"` and `pending?: boolean`。
- Produces: `TabsProps<T extends string>` with `items`, `value`, `onValueChange`, `label`。
- Produces: `DialogProps` with `open`, `title`, `originElement`, `fallbackFocusElementId`, `initialFocusElementId`, `onClose` and `children`; `BottomSheet` consumes the same focus contract.
- Produces: semantic CSS classes and variables used by all later tasks。

- [ ] **Step 1: 安裝一致的 SVG 圖示套件**

Run:

```bash
npm install @phosphor-icons/react
```

Expected: `package.json` and `package-lock.json` include `@phosphor-icons/react`; no other dependency changes.

- [ ] **Step 2: 寫出會失敗的共用元件測試**

Create `src/ui/ui-primitives.test.tsx` with focused behavior:

```tsx
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { Dialog } from "./dialog";
import { Field } from "./field";
import { Tabs } from "./tabs";

afterEach(cleanup);

describe("UI primitives", () => {
  it("announces pending buttons without allowing a second action", () => {
    render(<Button pending>建立房間</Button>);
    expect(screen.getByRole("button", { name: "建立房間，處理中" }))
      .toBeDisabled();
  });

  it("connects field help and errors to the input", () => {
    render(
      <Field id="nickname" label="暱稱" hint="同桌朋友會看到" error="請輸入暱稱">
        <input id="nickname" />
      </Field>,
    );
    expect(screen.getByLabelText("暱稱")).toHaveAttribute(
      "aria-describedby",
      "nickname-hint nickname-error",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("請輸入暱稱");
  });

  it("moves and selects tabs with arrow keys", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs
        label="點餐檢視"
        value="menu"
        onValueChange={onValueChange}
        items={[
          { value: "menu", label: "菜單" },
          { value: "mine", label: "我的餐點" },
        ]}
      />,
    );
    screen.getByRole("tab", { name: "菜單" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenCalledWith("mine");
  });

  it("closes a dialog on Escape and restores trigger focus", async () => {
    const user = userEvent.setup();
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const onClose = vi.fn();
    render(
      <Dialog open title="確認結束點餐" originElement={trigger} onClose={onClose}>
        內容
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});
```

- [ ] **Step 3: 執行測試並確認因元件不存在而失敗**

Run:

```bash
npm test -- src/ui/ui-primitives.test.tsx
```

Expected: FAIL with unresolved imports from `src/ui/`.

- [ ] **Step 4: 實作共用元件的最小公開介面**

Use a typed cloning strategy in `Field` so the owned input receives accessibility attributes:

```tsx
export interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactElement<{
    "aria-describedby"?: string;
    "aria-invalid"?: boolean;
  }>;
}

export function Field({ id, label, hint, error, children }: FieldProps) {
  const describedBy = [
    hint ? `${id}-hint` : null,
    error ? `${id}-error` : null,
  ].filter(Boolean).join(" ") || undefined;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, {
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })}
      {hint ? <p id={`${id}-hint`} className="field-hint">{hint}</p> : null}
      {error ? <p id={`${id}-error`} className="field-error" role="alert">{error}</p> : null}
    </div>
  );
}
```

Implement `Tabs` with generic values and roving focus:

```tsx
export interface TabItem<T extends string> {
  value: T;
  label: string;
}

export interface TabsProps<T extends string> {
  label: string;
  value: T;
  items: readonly TabItem<T>[];
  onValueChange: (value: T) => void;
}
```

Implement `Dialog` and `BottomSheet` with `role="dialog"`, `aria-modal`, title association, Escape handling, focus trapping and focus restoration. When `initialFocusElementId` exists, focus it after opening; otherwise focus the first interactive child. `BottomSheet` shares the dialog behavior and differs only by its `bottom-sheet` class.

- [ ] **Step 5: 建立 token 與主題**

`src/app/styles/tokens.css` must define both light defaults and dark overrides:

```css
:root {
  color-scheme: light;
  --color-bg: #fffbeb;
  --color-surface: #ffffff;
  --color-text: #0f172a;
  --color-text-muted: #52606d;
  --color-primary: #9a3412;
  --color-on-primary: #ffffff;
  --color-success: #047857;
  --color-danger: #b91c1c;
  --color-border: #e7ded2;
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-6: 1.5rem;
  --space-8: 2rem;
  --radius-sm: 0.5rem;
  --radius-md: 0.75rem;
  --radius-lg: 1rem;
  --motion-fast: 150ms;
  --motion-standard: 220ms;
  --layer-sticky: 20;
  --layer-overlay: 100;
}

@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --color-bg: #1c1917;
    --color-surface: #292524;
    --color-text: #fafaf9;
    --color-text-muted: #d6d3d1;
    --color-primary: #fdba74;
    --color-on-primary: #431407;
    --color-success: #6ee7b7;
    --color-danger: #fca5a5;
    --color-border: #57534e;
  }
}
```

Use `Noto_Sans_TC` from `next/font/google` in `src/app/layout.tsx`, expose its variable on `<body>`, import only `globals.css` there, and let `globals.css` import the three focused stylesheets.

- [ ] **Step 6: 執行共用元件及全站基準測試**

Run:

```bash
npm test -- src/ui/ui-primitives.test.tsx src/app/page.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 7: 提交設計基礎**

```bash
git add package.json package-lock.json src/app/layout.tsx src/app/globals.css src/app/styles src/ui
git commit -m "feat: add accessible ui design foundation"
```

---

### Task 2: 重整首頁、房間狀態與加入流程

**Files:**
- Modify: `src/app/page.tsx`
- Modify: `src/app/page.test.tsx`
- Modify: `src/app/join/page.tsx`
- Modify: `src/app/join/[inviteToken]/page.tsx`
- Modify: `src/app/privacy/page.tsx`
- Modify: `src/app/rooms/[roomId]/resume/page.tsx`
- Modify: `src/features/rooms/ui/owned-room-list.tsx`
- Modify: `src/features/rooms/ui/owned-room-list.test.tsx`
- Modify: `src/features/participants/ui/join-room-form.tsx`
- Modify: `src/features/participants/ui/join-room-form.test.tsx`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Consumes: `ButtonLink`, `Field`, `InlineNotice`, `EmptyState` from Task 1.
- Produces: room cards that continue through `/rooms/${room.id}/resume`, where the existing resume page resolves the correct workflow state.
- Preserves: invite token never appears in DOM, localStorage or sessionStorage.

- [ ] **Step 1: 更新首頁測試以固定新的資訊層級**

Change the primary assertions in `src/app/page.test.tsx`:

```tsx
expect(screen.getByRole("heading", { name: "一起點餐，不再漏單" }))
  .toBeVisible();
expect(screen.getByRole("link", { name: "建立點餐房" }))
  .toHaveAttribute("href", "/rooms/new");
expect(screen.getByRole("link", { name: "加入朋友的房間" }))
  .toHaveAttribute("href", "/join");
expect(screen.getByRole("region", { name: "最近的點餐房" })).toBeVisible();
```

Add an owned-room assertion that the card exposes code, readable status and one continuation action.

- [ ] **Step 2: 新增加入表單格式化及恢復文案測試**

Add to `join-room-form.test.tsx`:

```tsx
it("normalizes the visible room code and keeps the error beside the field", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ error: { code: "room_unavailable" } }), {
      status: 404,
    }),
  ));
  const user = userEvent.setup();
  render(<JoinRoomForm credential={{ kind: "roomCode" }} />);

  await user.type(screen.getByLabelText("房間代碼"), "ab12cd");
  expect(screen.getByLabelText("房間代碼")).toHaveValue("AB12CD");
  await user.type(screen.getByLabelText("暱稱"), "小美");
  await user.click(screen.getByRole("button", { name: "加入房間" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "找不到可加入的房間，請確認代碼後再試",
  );
  expect(screen.getByLabelText("房間代碼")).toHaveAttribute(
    "aria-describedby",
    expect.stringContaining("room-code-error"),
  );
});
```

- [ ] **Step 3: 執行測試並確認舊畫面不符合新文案**

Run:

```bash
npm test -- src/app/page.test.tsx src/features/rooms/ui/owned-room-list.test.tsx src/features/participants/ui/join-room-form.test.tsx
```

Expected: FAIL on new link names, region and uppercase room-code behavior.

- [ ] **Step 4: 實作首頁與房間卡**

Use a hero section and a labelled recent-room section:

```tsx
<main className="app-page home-page">
  <section className="hero-card" aria-labelledby="home-title">
    <p className="eyebrow">同桌點餐小幫手</p>
    <h1 id="home-title">一起點餐，不再漏單</h1>
    <p>拍下菜單、分享房間，大家用自己的手機完成點餐。</p>
    <div className="hero-actions">
      <ButtonLink href="/rooms/new">建立點餐房</ButtonLink>
      <ButtonLink href="/join" variant="secondary">加入朋友的房間</ButtonLink>
    </div>
  </section>
  <OwnedRoomList rooms={rooms} unavailable={roomListUnavailable} />
</main>
```

`OwnedRoomList` must render `<section aria-labelledby="recent-rooms-title">`, use the existing status-to-copy map, link every card to `/rooms/${room.id}/resume`, and display failures with `InlineNotice`.

- [ ] **Step 5: 實作加入、過期及隱私頁的共用外框**

Wrap pages in `app-page narrow-page`; add a clear title, short role-specific explanation, and a secondary back link. In `JoinRoomForm`, normalize only the visible short code:

```tsx
onChange={(event) =>
  setRoomCode(event.currentTarget.value.toUpperCase().replace(/\s/g, ""))
}
```

Continue sending `inviteToken` only in the request body. Map the existing `room_unavailable`, `invalid_credential`, `nickname_taken`, `rate_limited`, `request_identity_failed` and fallback codes to recovery copy. Keep `room_unavailable` generic so short-code probing cannot distinguish nonexistent from expired rooms; the authenticated resume page may still show the existing explicit expired state.

- [ ] **Step 6: 執行頁面回歸測試**

Run:

```bash
npm test -- src/app/page.test.tsx src/app/privacy/page.test.tsx src/app/rooms/[roomId]/resume/page.test.tsx src/features/rooms/ui/owned-room-list.test.tsx src/features/participants/ui/join-room-form.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 7: 提交入口流程**

```bash
git add src/app/page.tsx src/app/page.test.tsx src/app/join src/app/privacy src/app/rooms/[roomId]/resume src/features/rooms/ui src/features/participants/ui src/app/styles/flows.css
git commit -m "feat: redesign home and room entry flows"
```

---

### Task 3: 拆分菜單上傳與辨識進度

**Files:**
- Create: `src/features/menu/ui/menu-image-list.tsx`
- Create: `src/features/menu/ui/menu-image-list.test.tsx`
- Create: `src/features/menu/ui/recognition-progress-list.tsx`
- Create: `src/features/menu/ui/recognition-progress-list.test.tsx`
- Modify: `src/features/menu/ui/menu-upload-form.tsx`
- Modify: `src/features/menu/ui/menu-upload-form.test.tsx`
- Modify: `src/features/menu/ui/recognition-resume.tsx`
- Modify: `src/features/menu/ui/recognition-resume.test.tsx`
- Modify: `src/app/rooms/new/page.tsx`
- Modify: `src/app/rooms/new/page.test.tsx`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Produces: exported `SelectedMenuImageView { id: string; file: File; previewUrl: string }` and `MenuImageListProps` with `images`, `disabled`, `onMove`, `onRemove`。
- Produces: exported `RecognitionPageView` and `RecognitionProgressListProps` with `pages`, `uploadedCount`, `totalCount`, `reviewReady`, `reviewHref`。
- Preserves: upload preparation, Supabase signed upload, confirmation and recognition polling sequence.

- [ ] **Step 1: 寫出圖片清單與辨識進度的展示測試**

Create tests that render pure data without network mocks:

```tsx
render(
  <RecognitionProgressList
    pages={[
      {
        imageId: "image-1",
        jobId: "job-1",
        position: 0,
        attempts: 1,
        fileName: "正面.png",
        status: "completed",
        history: ["queued", "processing", "completed"],
      },
    ]}
    uploadedCount={1}
    totalCount={1}
    reviewReady
    reviewHref="/rooms/room-1/review"
  />,
);

expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
expect(screen.getByText("第 1 頁已完成")).toBeVisible();
expect(screen.getByRole("link", { name: "開始校對菜單" }))
  .toHaveAttribute("href", "/rooms/room-1/review");
```

`MenuImageList` test must retain the existing accessible move/remove names and verify width/height attributes or an `aspect-ratio` wrapper reserves preview space.

- [ ] **Step 2: 執行新測試並確認缺少元件**

Run:

```bash
npm test -- src/features/menu/ui/menu-image-list.test.tsx src/features/menu/ui/recognition-progress-list.test.tsx
```

Expected: FAIL with unresolved component imports.

- [ ] **Step 3: 實作純展示元件**

Move the selected-image view type out of `menu-upload-form.tsx` and export it from `menu-image-list.tsx`:

```ts
export interface SelectedMenuImageView {
  id: string;
  file: File;
  previewUrl: string;
}

export interface MenuImageListProps {
  images: SelectedMenuImageView[];
  disabled: boolean;
  onMove: (index: number, offset: -1 | 1) => void;
  onRemove: (id: string) => void;
}
```

Move the view type out of `menu-upload-form.tsx` and export it from `recognition-progress-list.tsx`:

```ts
export type RecognitionPageView = Omit<UploadedMenuImage, "status"> & {
  attempts: number;
  fileName: string;
  status: RecognitionStatus;
  history: RecognitionStatus[];
};
```

Import `RecognitionPageView` back into `menu-upload-form.tsx` and declare:

```ts
const [images, setImages] = useState<SelectedMenuImageView[]>([]);
const [uploadedPages, setUploadedPages] = useState<RecognitionPageView[]>([]);
```

Define status copy without leaking provider errors:

```ts
const recognitionStatusCopy = {
  queued: "等待辨識",
  processing: "辨識中",
  completed: "已完成",
  failed: "辨識失敗，可重新上傳",
} satisfies Record<RecognitionPageView["status"], string>;
```

Each row includes page number, filename, text status and a non-color-only icon. Use native `<progress max={totalCount} value={uploadedCount}>`.

- [ ] **Step 4: 將副作用留在 `MenuUploadForm`，把呈現交給新元件**

Keep `selectFiles`, `move`, `remove`, `uploadImages`, polling refs and cleanup in `MenuUploadForm`. Replace only the corresponding JSX:

```tsx
<MenuImageList
  images={images}
  disabled={isUploading}
  onMove={move}
  onRemove={remove}
/>
<RecognitionProgressList
  pages={uploadedPages}
  uploadedCount={uploadedCount}
  totalCount={images.length}
  reviewReady={reviewReady}
  reviewHref={roomId ? `/rooms/${roomId}/review` : undefined}
/>
```

The sole primary button is `建立房間並上傳`; it uses `pending={isUploading}` and remains disabled when no images exist.

- [ ] **Step 5: 更新續接辨識畫面**

Use the same `RecognitionProgressList` inside `RecognitionResume`; retain visibility-aware polling and redirect behavior. The resume page title explains that recognition continues while the user waits.

- [ ] **Step 6: 執行上傳與辨識回歸**

Run:

```bash
npm test -- src/features/menu/ui/menu-image-list.test.tsx src/features/menu/ui/recognition-progress-list.test.tsx src/features/menu/ui/menu-upload-form.test.tsx src/features/menu/ui/recognition-resume.test.tsx src/app/rooms/new/page.test.tsx
npm run typecheck
```

Expected: PASS, including existing upload request ordering and safe error metadata assertions.

- [ ] **Step 7: 提交主辦人上傳階段**

```bash
git add src/features/menu/ui src/app/rooms/new src/app/styles/flows.css
git commit -m "feat: clarify menu upload and recognition progress"
```

---

### Task 4: 拆分菜單校對及發布面板

**Files:**
- Create: `src/features/menu/ui/review/menu-issue-summary.tsx`
- Create: `src/features/menu/ui/review/menu-category-editor.tsx`
- Create: `src/features/menu/ui/review/menu-item-editor.tsx`
- Create: `src/features/menu/ui/review/menu-publish-panel.tsx`
- Create: `src/features/menu/ui/review/menu-review-components.test.tsx`
- Modify: `src/features/menu/ui/menu-review-editor.tsx`
- Modify: `src/features/menu/ui/menu-review-editor.test.tsx`
- Modify: `src/app/rooms/[roomId]/review/page.tsx`
- Modify: `src/app/rooms/[roomId]/review/page.test.tsx`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Consumes: `Button`, `Field`, `InlineNotice`, `Tabs` from Task 1.
- Produces: `MenuIssueSummary` with issues and `onSelectIssue(issue)` callback.
- Produces: controlled category/item editors; they receive one draft node and emit updated typed nodes.
- Produces: `MenuPublishPanel` that receives existing save/publish/share callbacks and exposes exactly one primary action for the current phase.
- Preserves: `validateMenuDraft`, API methods, published snapshot correction, invite rotation and QR retry semantics.

- [ ] **Step 1: 建立問題摘要跳轉與發布狀態測試**

Create `menu-review-components.test.tsx`:

```tsx
it("focuses the field selected from the issue summary", async () => {
  const user = userEvent.setup();
  const onSelectIssue = vi.fn();
  render(
    <MenuIssueSummary
      issues={[{
        code: "blank_name",
        path: "categories.0.items.0.name",
        message: "品項名稱不可空白",
      }]}
      onSelectIssue={onSelectIssue}
    />,
  );
  await user.click(screen.getByRole("button", { name: /品項名稱不可空白/ }));
  expect(onSelectIssue).toHaveBeenCalledWith(
    expect.objectContaining({ path: "categories.0.items.0.name" }),
  );
});

it("shows the share methods only after publication", () => {
  render(
    <MenuPublishPanel
      phase="published"
      roomCode="ABC234"
      inviteUrl="https://example.test/join/token"
      qrCodeDataUrl="data:image/png;base64,abc"
      pending={false}
      onSave={vi.fn()}
      onPublish={vi.fn()}
      onCopyInvite={vi.fn()}
      onRetryQrCode={vi.fn()}
      onRotateInvite={vi.fn()}
    />,
  );
  expect(screen.getByText("ABC234")).toBeVisible();
  expect(screen.getByRole("button", { name: "複製邀請連結" })).toBeEnabled();
  expect(screen.getByRole("img", { name: "房間 ABC234 的邀請 QR code" }))
    .toBeVisible();
});
```

- [ ] **Step 2: 執行新測試並確認元件尚未存在**

Run:

```bash
npm test -- src/features/menu/ui/review/menu-review-components.test.tsx
```

Expected: FAIL with unresolved imports.

- [ ] **Step 3: 實作受控校對元件**

Use the existing `MenuIssue`, `MenuDraftCategory`, `MenuDraftItem`, `MenuDraftOptionGroup` and `MenuDraftOption` types from `src/features/menu/domain/menu-draft.ts`. Define:

```ts
interface MenuIssueSummaryProps {
  issues: MenuIssue[];
  onSelectIssue: (issue: MenuIssue) => void;
}

type MenuPublishPhase = "editing" | "saving" | "ready" | "publishing" | "published";

interface MenuPublishPanelProps {
  phase: MenuPublishPhase;
  roomCode?: string;
  inviteUrl?: string;
  qrCodeDataUrl?: string;
  pending: boolean;
  error?: string;
  onSave: () => void;
  onPublish: () => void;
  onCopyInvite: () => void;
  onRetryQrCode: () => void;
  onRotateInvite: () => void;
}
```

`MenuCategoryEditor` receives exact update callbacks:

```ts
interface MenuCategoryEditorProps {
  category: MenuDraftCategory;
  categoryIndex: number;
  disabled: boolean;
  onChange: (categoryIndex: number, category: MenuDraftCategory) => void;
  onMove: (categoryIndex: number, offset: -1 | 1) => void;
  onRemove: (categoryIndex: number) => void;
}
```

`MenuItemEditor` follows the same controlled pattern for one item. Preserve stable IDs and existing `newItem`, `newGroup`, `newOption` creation semantics in the container; do not generate IDs while rendering.

- [ ] **Step 4: 把校對副作用與狀態保留在容器**

`MenuReviewEditor` keeps draft state, validation, save/publish/correction requests, QR generation, invite copy/rotation and page-tab selection. Replace nested editing JSX with the new components.

When selecting an issue:

```ts
function focusIssue(issue: MenuIssue) {
  setSelectedTab("content");
  requestAnimationFrame(() => {
    document.getElementById(issueElementId(issue.path))?.focus();
  });
}
```

Use `aria-live="polite"` for save/publish success, and keep request errors in the sticky panel with a retry action.

- [ ] **Step 5: 建立桌面雙欄與手機單欄樣式**

In `flows.css`, default to a single column. At `min-width: 64rem`, use:

```css
.menu-review-workspace {
  display: grid;
  grid-template-columns: minmax(18rem, 0.8fr) minmax(28rem, 1.2fr);
  gap: var(--space-6);
  align-items: start;
}

.menu-review-source {
  position: sticky;
  top: var(--space-4);
}
```

The sticky action panel must include `padding-bottom: max(var(--space-3), env(safe-area-inset-bottom))`.

- [ ] **Step 6: 執行校對與發布回歸**

Run:

```bash
npm test -- src/features/menu/ui/review/menu-review-components.test.tsx src/features/menu/ui/menu-review-editor.test.tsx src/app/rooms/[roomId]/review/page.test.tsx
npm run typecheck
```

Expected: PASS, including existing draft validation, publish, correction, invite and QR retry tests.

- [ ] **Step 7: 提交校對階段**

```bash
git add src/features/menu/ui/review src/features/menu/ui/menu-review-editor.tsx src/features/menu/ui/menu-review-editor.test.tsx src/app/rooms/[roomId]/review src/app/styles/flows.css
git commit -m "feat: redesign menu review and sharing flow"
```

---

### Task 5: 改造菜單瀏覽與品項客製體驗

**Files:**
- Create: `src/features/orders/ui/menu-browser.test.tsx`
- Modify: `src/features/orders/ui/menu-browser.tsx`
- Modify: `src/features/orders/ui/item-customizer.tsx`
- Modify: `src/features/orders/ui/item-customizer.test.tsx`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Consumes: `BottomSheet`, `Button`, `InlineNotice` from Task 1.
- Preserves: `ItemCustomizer` props and `onSubmit({ selectedOptions, quantity })` contract.
- Produces: menu item cards with item name, description, starting price, whole-table quantity and stable focus origin.

- [ ] **Step 1: 建立菜單卡及底部面板測試**

Add `menu-browser.test.tsx`:

```tsx
it("renders a complete accessible item card", () => {
  render(
    <MenuBrowser
      categories={[category]}
      orderLines={lines}
      onSelectItem={vi.fn()}
    />,
  );
  const card = screen.getByRole("button", { name: "自訂 珍珠奶茶" });
  expect(card).toHaveTextContent("固定甜度");
  expect(card).toHaveTextContent("起 NT$70");
  expect(card).toHaveTextContent("全桌已點 3 份");
});
```

Extend `item-customizer.test.tsx`:

```tsx
expect(screen.getByRole("dialog", { name: "自訂招牌奶茶" }))
  .toHaveClass("bottom-sheet");
expect(screen.getByText("本次小計 NT$85")).toBeVisible();
```

- [ ] **Step 2: 執行測試並確認舊文案與樣式失敗**

Run:

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/item-customizer.test.tsx
```

Expected: FAIL on whole-table copy, `bottom-sheet` class and subtotal.

- [ ] **Step 3: 重整菜單卡與分類導航**

Keep the category anchors and current `startingPrice` logic. Use a selected-count badge with text and icon, not color alone. Category navigation remains horizontally scrollable inside its own region on mobile but must not cause page-level overflow.

- [ ] **Step 4: 讓 `ItemCustomizer` 使用共用底部面板**

Replace the custom backdrop/focus implementation with:

```tsx
<BottomSheet
  open
  title={`自訂${item.name}`}
  originElement={originElement}
  fallbackFocusElementId={fallbackFocusElementId}
  onClose={close}
>
  {/* existing native radio/checkbox controls */}
</BottomSheet>
```

Keep native radio/checkbox controls, validation, optional single-choice reset, existing-line locked options and quantity range 1–99. Display:

```tsx
<strong aria-live="polite">
  本次小計 NT${(unitPriceTwd * quantity).toLocaleString("zh-TW")}
</strong>
```

- [ ] **Step 5: 執行品項選擇回歸**

Run:

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/item-customizer.test.tsx
npm run typecheck
```

Expected: PASS, including focus trap, Escape and trigger-focus restoration.

- [ ] **Step 6: 提交菜單與客製器**

```bash
git add src/features/orders/ui/menu-browser.tsx src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/item-customizer.tsx src/features/orders/ui/item-customizer.test.tsx src/app/styles/flows.css
git commit -m "feat: improve menu browsing and item customization"
```

---

### Task 6: 拆分共同點餐房與同步狀態

**Files:**
- Create: `src/features/orders/ui/order-room-header.tsx`
- Create: `src/features/orders/ui/member-strip.tsx`
- Create: `src/features/orders/ui/order-sync-notice.tsx`
- Create: `src/features/orders/ui/order-line.tsx`
- Create: `src/features/orders/ui/order-dock.tsx`
- Create: `src/features/orders/ui/lock-order-dialog.tsx`
- Create: `src/features/orders/ui/order-room-components.test.tsx`
- Modify: `src/features/orders/ui/order-tabs.tsx`
- Modify: `src/features/orders/ui/order-tabs.test.tsx`
- Modify: `src/features/rooms/ui/room-notices.tsx`
- Modify: `src/features/rooms/ui/room-notices.test.tsx`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Consumes: `Tabs`, `Dialog`, `Button`, `InlineNotice` from Task 1.
- Produces: `OrderDockProps { quantity: number; amountTwd: number; onOpenMine: () => void }`.
- Produces: `OrderSyncNoticeProps { status: RoomSyncStatus | null; queuedCount?: number }`.
- Produces: `OrderLine` presentation that receives resolved item/option names; it does not read the snapshot.
- Preserves: realtime connection lifecycle, outbox enqueue/replay, trusted snapshot application, optimistic local update and atomic lock result.

- [ ] **Step 1: 建立房間展示元件測試**

Create `order-room-components.test.tsx`:

```tsx
it("uses text as well as an icon for member presence", () => {
  render(
    <MemberStrip
      members={[
        { id: "guest", nickname: "小美", role: "guest", online: false },
      ]}
      currentParticipantId="guest"
    />,
  );
  expect(screen.getByText("小美（你）")).toBeVisible();
  expect(screen.getByText("離線")).toBeVisible();
});

it("opens my order from the persistent dock", async () => {
  const user = userEvent.setup();
  const onOpenMine = vi.fn();
  render(<OrderDock quantity={2} amountTwd={144} onOpenMine={onOpenMine} />);
  await user.click(screen.getByRole("button", { name: "查看我的餐點，2 份，NT$144" }));
  expect(onOpenMine).toHaveBeenCalledOnce();
});

it("explains that offline changes are queued", () => {
  render(<OrderSyncNotice status="offline" queuedCount={1} />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "目前離線，1 筆變更會在恢復連線後同步",
  );
});
```

- [ ] **Step 2: 更新 `OrderTabs` 行為測試**

Change tab copy to `菜單`, `大家點了`, `我的餐點`. Add:

```tsx
await user.click(
  screen.getByRole("button", { name: "查看我的餐點，2 份，NT$144" }),
);
expect(screen.getByRole("tab", { name: "我的餐點" }))
  .toHaveAttribute("aria-selected", "true");
```

Retain all existing assertions for host-only locking, atomic lock snapshot, ARIA key navigation, mutation failures, realtime snapshots and offline queue behavior.

- [ ] **Step 3: 執行測試並確認新元件與新文案尚未實作**

Run:

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

Expected: FAIL on unresolved imports and new dock behavior.

- [ ] **Step 4: 實作純展示元件**

`LockOrderDialog` uses the shared `Dialog` and keeps cancel as initial focus. `OrderLine` receives:

```ts
interface OrderLineProps {
  lineId: string;
  itemName: string;
  optionNames: string[];
  quantity: number;
  subtotalTwd: number;
  highlighted: boolean;
  editable: boolean;
  pending: boolean;
  onEdit?: (origin: HTMLButtonElement) => void;
  onRemove?: () => void;
}
```

Use explicit edit and remove accessible names; danger action remains spatially separated.

- [ ] **Step 5: 將 `OrderTabs` 降為狀態容器**

Keep all effects and mutations in `OrderTabs`. Replace its inline header, members, status, lines, dock and dialog JSX with focused components. Use the shared `Tabs` public interface:

```tsx
<Tabs
  label="點餐檢視"
  value={selectedTab}
  onValueChange={selectTab}
  items={[
    { value: "menu", label: "菜單" },
    { value: "everyone", label: "大家點了" },
    { value: "mine", label: "我的餐點" },
  ]}
/>
```

When `OrderDock` is activated, call `selectTab("mine", true)`. Keep the current server-returned line as the only authoritative mutation result.

- [ ] **Step 6: 改善通知與離線恢復文案**

`RoomNotices` uses `InlineNotice` but preserves mark-read server actions. When outbox enqueue succeeds, increment a local `queuedCount`. Wrap the existing replay callback so successful replay resets it:

```ts
replay: async (latestSnapshot, signal) => {
  const result = await outbox.replay(latestSnapshot, signal);
  setQueuedCount(0);
  return result;
},
```

If status becomes `locked`, say that the room is read-only and queued changes could not be applied.

- [ ] **Step 7: 執行完整共同點餐回歸**

Run:

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx src/features/rooms/ui/room-notices.test.tsx src/features/realtime/browser/order-outbox.test.ts src/features/realtime/browser/room-channel.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 8: 提交共同點餐房**

```bash
git add src/features/orders/ui src/features/rooms/ui/room-notices.tsx src/features/rooms/ui/room-notices.test.tsx src/app/styles/flows.css
git commit -m "feat: redesign collaborative ordering room"
```

---

### Task 7: 改造結算頁與全站響應式行為

**Files:**
- Modify: `src/features/orders/ui/order-summary.tsx`
- Modify: `src/features/orders/ui/order-summary.test.tsx`
- Modify: `src/app/rooms/[roomId]/summary/page.tsx`
- Modify: `src/app/rooms/[roomId]/summary/page.test.tsx`
- Modify: `src/app/styles/base.css`
- Modify: `src/app/styles/primitives.css`
- Modify: `src/app/styles/flows.css`

**Interfaces:**
- Consumes: `Tabs`, `EmptyState` from Task 1.
- Preserves: `buildOrderSummary(snapshot)` output and the atomic locked snapshot as the source of totals.
- Produces: locale-formatted, tabular price presentation and responsive item/participant summaries.

- [ ] **Step 1: 新增結算資訊層級測試**

Add to `order-summary.test.tsx`:

```tsx
expect(screen.getByRole("heading", { name: "點餐結算" })).toBeVisible();
expect(screen.getByText("總計 NT$214")).toHaveClass("summary-grand-total");
expect(screen.getByRole("tab", { name: "依品項" })).toHaveAttribute(
  "aria-selected",
  "true",
);
expect(screen.getByText("NT$144")).toHaveClass("tabular-nums");
```

Retain existing by-item and by-participant total assertions.

- [ ] **Step 2: 執行結算測試並確認樣式契約失敗**

Run:

```bash
npm test -- src/features/orders/ui/order-summary.test.tsx src/app/rooms/[roomId]/summary/page.test.tsx
```

Expected: FAIL on the new semantic classes.

- [ ] **Step 3: 使用共用分頁並改善結算層級**

Keep `buildOrderSummary` unchanged. Replace local tab key handling with `Tabs`; move grand total to the header summary card; apply `tabular-nums` to all prices and quantities. Empty locked rooms render:

```tsx
<EmptyState
  title="這個房間沒有點餐內容"
  description="點餐已結束，因此目前沒有需要結算的項目。"
/>
```

- [ ] **Step 4: 完成三個響應式層級**

CSS requirements:

```css
.app-page,
.ordering-page-shell {
  min-height: 100dvh;
  padding:
    max(var(--space-4), env(safe-area-inset-top))
    var(--space-4)
    max(6rem, calc(5rem + env(safe-area-inset-bottom)));
}

@media (min-width: 48rem) {
  .app-page,
  .ordering-page-shell {
    padding-inline: var(--space-8);
  }
}

@media (min-width: 64rem) {
  .ordering-room-layout {
    grid-template-columns: 14rem minmax(0, 1fr);
  }
}
```

Add `min-width: 0` to grid/flex children, `overflow-wrap: anywhere` to user/menu text, and confine horizontal scrolling to `.category-nav`.

- [ ] **Step 5: 執行結算與 CSS build 驗證**

Run:

```bash
npm test -- src/features/orders/ui/order-summary.test.tsx src/app/rooms/[roomId]/summary/page.test.tsx
npm run typecheck
npm run build
```

Expected: PASS; Next.js accepts all CSS imports and responsive rules.

- [ ] **Step 6: 提交結算與響應式版面**

```bash
git add src/features/orders/ui/order-summary.tsx src/features/orders/ui/order-summary.test.tsx src/app/rooms/[roomId]/summary src/app/styles
git commit -m "feat: refine order summary and responsive layouts"
```

---

### Task 8: 加入全流程無障礙與主題驗收

**Files:**
- Modify: `tests/e2e/accessibility-and-retention.spec.ts`
- Modify: `tests/e2e/menu-digitization.spec.ts`
- Modify: `tests/e2e/collaborative-ordering.spec.ts`
- Modify: `playwright.config.ts`
- Modify: `docs/qa/usability-protocol.md`

**Interfaces:**
- Consumes: all redesigned pages and components.
- Produces: automated acceptance for keyboard flow, theme contrast hooks, 375px overflow, safe-area spacing and reduced motion.
- Preserves: existing retention and security assertions.

- [ ] **Step 1: 新增 375px 無溢位及固定操作列檢查**

Add a helper in `accessibility-and-retention.spec.ts`:

```ts
async function expectNoPageOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.clientWidth);
}
```

For home, join, upload, review, ordering and summary pages, set:

```ts
await page.setViewportSize({ width: 375, height: 812 });
await expectNoPageOverflow(page);
```

On ordering/review pages, assert the last content item can be scrolled above the sticky bar with `expect(locator).toBeInViewport()`.

- [ ] **Step 2: 新增鍵盤、減少動態及深色測試**

Use Playwright emulation:

```ts
test.use({ colorScheme: "dark", reducedMotion: "reduce" });

await page.goto("/");
await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
await page.keyboard.press("Tab");
await expect(page.locator(":focus-visible")).toBeVisible();
```

In collaborative ordering, exercise ArrowRight/Home/End across tabs and Escape in the item bottom sheet and lock dialog. Assert focus returns to the triggering control.

- [ ] **Step 3: 更新主要流程選擇器與文案**

Use role-based selectors matching the approved copy:

```ts
await page.getByRole("link", { name: "建立點餐房" }).click();
await page.getByRole("button", { name: "建立房間並上傳" }).click();
await page.getByRole("link", { name: "開始校對菜單" }).click();
await page.getByRole("tab", { name: "我的餐點" }).click();
```

Do not replace API-state assertions with visual-only assertions; E2E must continue proving upload, publish, join, realtime order and atomic lock behavior.

- [ ] **Step 4: 更新人工可用性驗收文件**

Add explicit checks to `docs/qa/usability-protocol.md`:

- 10 位首次使用者中至少 8 位不經提示完成加入與新增一筆餐點。
- 375px、手機橫向及 200% 文字縮放沒有關鍵內容裁切。
- 深淺色下文字、邊界、焦點、停用及錯誤狀態均可辨識。
- VoiceOver／TalkBack 能宣告房間狀態、分頁選取、錯誤及同步結果。
- 離線操作明確說明已排隊，恢復連線後能確認同步結果。

- [ ] **Step 5: 執行 focused E2E**

Run with the already documented local harness:

```bash
npm run test:e2e:host -- tests/e2e/menu-digitization.spec.ts tests/e2e/collaborative-ordering.spec.ts tests/e2e/accessibility-and-retention.spec.ts
```

Expected: PASS on mobile Chrome and configured WebKit projects; no real OpenAI calls because the harness uses the fake extractor.

- [ ] **Step 6: 提交端對端驗收**

```bash
git add tests/e2e playwright.config.ts docs/qa/usability-protocol.md
git commit -m "test: cover redesigned mobile ordering experience"
```

---

### Task 9: 全域回歸與交付證據

**Files:**
- Modify only if a failing check reveals a regression in files already owned by Tasks 1–8.

**Interfaces:**
- Consumes: completed UI redesign.
- Produces: clean lint, typecheck, unit/integration test, production build and focused E2E evidence.

- [ ] **Step 1: 執行格式與靜態檢查**

Run:

```bash
npm run lint
npm run typecheck
```

Expected: both exit 0 with no warnings introduced by this work.

- [ ] **Step 2: 執行完整單元與整合測試**

Run:

```bash
npm test
```

Expected: all Vitest suites pass; existing API, domain, realtime and server tests remain unchanged.

- [ ] **Step 3: 執行 production build**

Run:

```bash
npm run build
```

Expected: Next.js production build exits 0 with no CSS import, hydration or type errors.

- [ ] **Step 4: 執行跨瀏覽器關鍵流程**

Run:

```bash
npm run test:e2e:host -- tests/e2e/menu-digitization.spec.ts tests/e2e/collaborative-ordering.spec.ts tests/e2e/accessibility-and-retention.spec.ts
```

Expected: all configured mobile Chrome and WebKit tests pass.

- [ ] **Step 5: 檢查變更品質**

Run:

```bash
git diff --check
git status --short
```

Expected: no whitespace errors; status contains only intended redesign files and does not include `.env*`, generated artifacts, `.codex/` or secrets.

- [ ] **Step 6: 提交最終回歸修正（只有實際有修正時）**

```bash
git add package.json package-lock.json playwright.config.ts src/app src/features src/ui tests/e2e docs/qa/usability-protocol.md
git commit -m "fix: resolve ui redesign regressions"
```

Expected: skip this commit when Steps 1–5 pass without code changes.
