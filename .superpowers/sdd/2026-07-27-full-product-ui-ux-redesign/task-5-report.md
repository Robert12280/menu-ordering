# Task 5：菜單瀏覽與品項客製體驗

基準 commit：`be49793553a5de4960829b75b3dcf75301090c82`

## 實作摘要

- 新增菜單卡測試，確認名稱、說明、起始價格與「全桌已點」數量文案。
- 菜單卡一律顯示起始價格；已點數量以圖示加文字呈現，分類導覽只在自身水平捲動區捲動。
- `ItemCustomizer` 改用共用 `BottomSheet`、`Button` 與 `InlineNotice`，保留原生 radio／checkbox、選項鎖定、可選單選重設、1–99 數量和 `onSubmit({ selectedOptions, quantity })`。
- 顯示具 `aria-live="polite"` 的本次小計；移除既有品項時把焦點交回作用中的分頁。
- 更新 `order-tabs` 整合測試的舊「全桌 3 份」文案斷言，使其符合新的 UI 規格。

## RED

先新增 `menu-browser.test.tsx` 的完整卡片斷言，並在 `item-customizer.test.tsx` 斷言共用底部面板 class 與本次小計。

命令：

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/item-customizer.test.tsx
```

結果（exit 1）：

```text
Test Files  2 failed (2)
Tests  2 failed | 5 passed (7)

item-customizer: Expected class bottom-sheet; received item-customizer
menu-browser: Expected 起 NT$70; received NT$70全桌 3 份
```

完整失敗訊息確認分別由尚未採用 `BottomSheet`／小計與舊菜單卡文案造成。

## GREEN

完成最小實作後，先執行聚焦與整合回歸測試：

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/item-customizer.test.tsx src/features/orders/ui/order-tabs.test.tsx
```

結果：

```text
Test Files  3 passed (3)
Tests  19 passed (19)
```

最終驗證命令：

```bash
npm test
npm run typecheck
npm run lint
git diff --check
```

結果（皆 exit 0）：

```text
Test Files  72 passed (72)
Tests  548 passed (548)

> tsc --noEmit

> eslint .
```

`git diff --check` 沒有輸出，代表沒有 whitespace errors。

## 檔案

- `src/features/orders/ui/menu-browser.tsx`
- `src/features/orders/ui/menu-browser.test.tsx`
- `src/features/orders/ui/item-customizer.tsx`
- `src/features/orders/ui/item-customizer.test.tsx`
- `src/features/orders/ui/order-tabs.test.tsx`
- `src/app/styles/flows.css`

## Fix round 1：菜單卡可及描述

### RED

先在 `menu-browser.test.tsx` 增加斷言，要求卡片維持 `自訂 珍珠奶茶` 可及名稱，並以 item ID 衍生的 `aria-describedby` 連結到可見的描述、價格與全桌數量節點。

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx
```

結果（exit 1）：

```text
Test Files  1 failed (1)
Tests  1 failed (1)

Expected ["menu-item-description-20000000-0000-4000-8000-000000000002"]
Received []
```

### GREEN

新增穩定的 `menu-item-description-<item.id>`、`menu-item-price-<item.id>` 與 `menu-item-count-<item.id>`。描述只會在品項確實具備描述時加入 `aria-describedby`；價格與全桌數量一律加入。

```bash
npm test -- src/features/orders/ui/menu-browser.test.tsx src/features/orders/ui/order-tabs.test.tsx
npm run typecheck
npm run lint
git diff --check
```

結果（皆 exit 0）：

```text
Test Files  2 passed (2)
Tests  13 passed (13)

> tsc --noEmit

> eslint .
```

`git diff --check` 沒有輸出。
