# Task 6 報告：拆分共同點餐房與同步狀態

## 狀態

PASS

基準 commit：`340304cc657261cb815d919f58080fc19bf82c14`

## 實作摘要

- 新增 `OrderRoomHeader`、`MemberStrip`、`OrderSyncNotice`、`OrderLine`、`OrderDock`、`LockOrderDialog` 六個純展示元件。
- `OrderTabs` 仍唯一持有 snapshot state、mutation、realtime connection lifecycle、outbox enqueue/replay、trusted snapshot application、highlight timer 與 atomic lock result。
- 展示元件不接受 `RoomSnapshot`，也沒有 `fetch`、`OrderOutbox`、`connectRoomChannel` 或資料 effect。
- 改用 Task 1 的 `Tabs`、`Dialog`、`Button`、`InlineNotice`；Tab 文案為「菜單／大家點了／我的餐點」。
- dock 啟動會執行 `selectTab("mine", true)`，切換並聚焦「我的餐點」。
- optimistic save 仍只採用 server-returned line；atomic lock 仍只採用 server-returned locked snapshot。
- outbox enqueue 成功返回後才增加 `queuedCount`；enqueue 拋錯時不增加。replay 只有在 resolve 後清零，reject 時保留。
- locked 狀態優先於 channel 的 online 狀態，並呈現唯讀；若有 queue，會說明離線變更無法套用。
- `RoomNotices` 改用 `InlineNotice`，mark-read server action、局部已讀與錯誤恢復行為保留。

## TDD 證據

### RED 1：新展示元件、文案、dock 與 queue/replay 行為

先新增／更新測試，尚未寫正式碼：

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

輸出：

```text
FAIL  src/features/orders/ui/order-room-components.test.tsx
Error: Failed to resolve import "./lock-order-dialog"

FAIL  src/features/orders/ui/order-tabs.test.tsx
Test Files  2 failed (2)
Tests       12 failed | 4 passed (16)
Duration    2.22s
EXIT_CODE=1
```

主要預期失敗：

- 六個新展示元件尚不存在。
- 舊 Tab／dock 文案仍是「大家點了什麼／我的點餐」。
- dock 尚不是可啟動按鈕。
- offline notice 尚未顯示 queued count。
- replay 尚未清除 queued count。
- locked 尚未合併唯讀與未套用變更說明。

RED 中 enqueue-storage 測試最初把錯誤文案寫死成容器文案，但實際錯誤由既有 `ItemCustomizer` 邊界呈現；在寫正式碼前把斷言修正為「錯誤可見且 queued count 不增加」，使測試只鎖定本 Task 的行為。

### GREEN 1：展示元件與狀態容器拆分

第一次 GREEN 檢查：

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

輸出：

```text
Test Files  1 failed | 1 passed (2)
Tests       2 failed | 20 passed (22)
EXIT_CODE=1
```

兩個剩餘失敗都是既有相容性：

- syncing 文案需保留精確「同步中」。
- locked notice 使用 danger tone 時成為 `alert`，但同步狀態契約需保留 `role="status"`。

最小修正後重跑：

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

輸出：

```text
Test Files  2 passed (2)
Tests       22 passed (22)
Duration    1.33s
EXIT_CODE=0
```

### RED 2：trusted locked snapshot 不得被 online 遮蔽

自審時先新增回歸測試：

```bash
npm test -- src/features/orders/ui/order-tabs.test.tsx -t "keeps a locked trusted snapshot read-only when the channel reports online"
```

輸出：

```text
FAIL  src/features/orders/ui/order-tabs.test.tsx
TestingLibraryElementError: Unable to find role="status"
Test Files  1 failed (1)
Tests       1 failed | 16 skipped (17)
Duration    1.65s
EXIT_CODE=1
```

原因是 channel 的 `online` 狀態蓋過 snapshot 的 `locked` 狀態。

### GREEN 2：locked snapshot 優先

只調整傳給 `OrderSyncNotice` 的狀態優先序後：

```bash
npm test -- src/features/orders/ui/order-tabs.test.tsx -t "keeps a locked trusted snapshot read-only when the channel reports online"
```

輸出：

```text
Test Files  1 passed (1)
Tests       1 passed | 16 skipped (17)
Duration    826ms
EXIT_CODE=0
```

### RED 3：replay 清零後仍要說明未套用變更

Self-review 發現 replay resolve 後 `queuedCount` 依規格清零，但後續 locked 文案仍必須說明離線變更無法套用。先補測試：

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx -t "explains unapplied offline changes after a locked replay clears the queue"
```

輸出：

```text
FAIL  src/features/orders/ui/order-room-components.test.tsx
Expected: 點餐已結束，房間目前為唯讀，離線變更無法套用
Received: 點餐已結束，房間目前為唯讀
Test Files  1 failed (1)
Tests       1 failed | 6 skipped (7)
EXIT_CODE=1
```

### GREEN 3：locked 零計數文案保留未套用說明

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx -t "explains unapplied offline changes after a locked replay clears the queue"
```

輸出：

```text
Test Files  1 passed (1)
Tests       1 passed | 6 skipped (7)
Duration    613ms
EXIT_CODE=0
```

## 驗證

### Task 6 focused regression

```bash
npm test -- src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx src/features/rooms/ui/room-notices.test.tsx src/features/realtime/browser/order-outbox.test.ts src/features/realtime/browser/room-channel.test.ts
```

最終輸出：

```text
Test Files  5 passed (5)
Tests       48 passed (48)
Duration    1.37s
EXIT_CODE=0
```

### TypeScript

```bash
npm run typecheck
```

輸出：

```text
> tsc --noEmit
EXIT_CODE=0
```

### ESLint

```bash
npm run lint
```

輸出：

```text
> eslint .
EXIT_CODE=0
```

### Full suite

```bash
npm test
```

輸出：

```text
Test Files  73 passed (73)
Tests       560 passed (560)
Duration    7.94s
EXIT_CODE=0
```

### Diff hygiene / boundary audit

```bash
git diff --check
```

輸出：

```text
EXIT_CODE=0
```

展示元件邊界稽核：

```bash
rg -n "RoomSnapshot|fetch\\(|useEffect|useState|OrderOutbox|connectRoomChannel" \
  src/features/orders/ui/order-room-header.tsx \
  src/features/orders/ui/member-strip.tsx \
  src/features/orders/ui/order-sync-notice.tsx \
  src/features/orders/ui/order-line.tsx \
  src/features/orders/ui/order-dock.tsx \
  src/features/orders/ui/lock-order-dialog.tsx
```

輸出：無匹配。

容器 ownership 稽核確認 `connectRoomChannel`、`new OrderOutbox`、`enqueue`、`replay`、`setSnapshot`、`saveLine`、`removeLine`、`lockRoom` 仍全在 `order-tabs.tsx`。

## 自審

- 既有 host-only lock、atomic lock snapshot、ARIA roving focus、mutation rejection、trusted realtime snapshot、highlight、single-flight reconnect、abort-on-unmount、offline queue 斷言均保留，未刪除或放寬。
- `OrderLine` 只接收已解析 `itemName` / `optionNames`，不接收 snapshot。
- lock cancel 是 shared `Dialog` 的 initial focus；danger action 以獨立 wrapper 與間距分隔。
- shared `Tabs` item 契約可提供穩定 `tabId` / `panelId`；Task 6 使用相同 ID 進行 focus 與 tab/tabpanel 程式化關聯。

## 變更檔案

- `src/features/orders/ui/order-room-header.tsx`
- `src/features/orders/ui/member-strip.tsx`
- `src/features/orders/ui/order-sync-notice.tsx`
- `src/features/orders/ui/order-line.tsx`
- `src/features/orders/ui/order-dock.tsx`
- `src/features/orders/ui/lock-order-dialog.tsx`
- `src/features/orders/ui/order-room-components.test.tsx`
- `src/features/orders/ui/order-tabs.tsx`
- `src/features/orders/ui/order-tabs.test.tsx`
- `src/features/rooms/ui/room-notices.tsx`
- `src/features/rooms/ui/room-notices.test.tsx`
- `src/app/styles/flows.css`

## Review 修正：locked queue 歷史與 Tabs 關聯

### 修正摘要

- 新增 `hadQueuedChanges`：只在 `outbox.enqueue(input)` 成功返回後設為 `true`；成功 replay 只將 `queuedCount` 清為 `0`，不清除歷史旗標。
- locked 文案現在區分：
  - 從未成功 queue：只說明房間已唯讀。
  - 仍有 queued count：顯示筆數與無法套用。
  - 曾成功 queue、replay 後 count 已清零：仍說明離線變更無法套用。
- shared `Tabs` 的 `TabItem` 契約可成對提供 `tabId` / `panelId`，Tab 會輸出穩定 `id` 與 `aria-controls`。
- `OrderTabs` panel 使用同一組 `panelId` 與 `aria-labelledby`；程式化 focus 也改由穩定 tab ID 定位。

### RED

```bash
npm test -- src/ui/ui-primitives.test.tsx src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

輸出：

```text
Test Files  3 failed (3)
Tests       4 failed | 27 passed (31)
EXIT_CODE=1
```

預期失敗：

- shared Tabs 尚未輸出 tab `id` / `aria-controls`。
- OrderTabs panel 尚未以 `aria-labelledby` 關聯 active tab。
- 從未 queue 的 locked room 錯誤宣稱有離線變更未套用。
- enqueue storage failure 後 locked 仍錯誤宣稱有離線變更未套用。

### GREEN

```bash
npm test -- src/ui/ui-primitives.test.tsx src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

輸出：

```text
Test Files  3 passed (3)
Tests       31 passed (31)
Duration    1.36s
EXIT_CODE=0
```

### Review 修正 focused regression

```bash
npm test -- src/ui/ui-primitives.test.tsx src/features/orders/ui/order-room-components.test.tsx src/features/orders/ui/order-tabs.test.tsx src/features/rooms/ui/room-notices.test.tsx src/features/realtime/browser/order-outbox.test.ts src/features/realtime/browser/room-channel.test.ts
```

輸出：

```text
Test Files  6 passed (6)
Tests       55 passed (55)
Duration    1.45s
EXIT_CODE=0
```

### Review 修正 typecheck / lint

```bash
npm run typecheck
npm run lint
```

輸出：

```text
tsc --noEmit
EXIT_CODE=0

eslint .
EXIT_CODE=0
```

### Review 修正 full suite

```bash
npm test
```

輸出：

```text
Test Files  73 passed (73)
Tests       561 passed (561)
Duration    7.76s
EXIT_CODE=0
```
