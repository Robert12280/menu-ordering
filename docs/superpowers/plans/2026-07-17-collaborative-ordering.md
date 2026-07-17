# 多人協作點餐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已發布的結構化菜單上加入免註冊參與者、結構化選項計價、20 人內即時透明協作、斷線恢復、發起人鎖單與兩種最終彙整。

**Architecture:** PostgreSQL RPC 與 RLS 是權限、價格、版本與狀態的唯一裁決者；Next.js 提供成員加入、房間快照與操作 API。Supabase private Broadcast 只通知已提交變更，Presence 只顯示在線成員；用戶端可從完整快照恢復，不把 WebSocket 當資料庫。

**Tech Stack:** 延續菜單數位化計畫的 Next.js、TypeScript、Supabase、Vitest、Testing Library、Playwright；新增 QR code 產生器與瀏覽器本機 outbox，不新增全域狀態框架。

## Global Constraints

- 必須先完成 `2026-07-17-menu-digitization.md` 且其完整驗證為綠燈。
- 每房最多 20 位成員；房內暱稱去除首尾空白後為 1–20 個可見字元，英文字母不分大小寫且不得重複。
- 所有人可查看在線成員、每道菜總數與每個人的選擇；參與者只能修改自己的訂單。
- 每筆訂單數量為 1–99；價格一律由伺服器以 TWD 整數重算。
- 同一參與者、品項及完全相同選項集合合併為同一訂單行。
- 即時事件只負責通知；PostgreSQL 與房間快照是唯一真相。
- `locked` 房間拒絕所有菜單與訂單修改。
- 每個行為先寫失敗測試；日常測試不得依賴外部網路。

## Authoritative References

- [Supabase Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous)
- [Supabase Broadcast for database changes](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes)
- [Supabase Presence](https://supabase.com/docs/guides/realtime/presence)

---

## File Structure Map

```text
supabase/migrations/202607170002_collaborative_ordering.sql 成員、訂單、通知、RPC、RLS、Broadcast
supabase/tests/collaborative_ordering.sql                     pgTAP 權限、價格、競爭測試
src/features/participants/domain/nickname.ts                 暱稱正規化
src/features/participants/server/join-room.ts                token／短碼加入 use case
src/features/participants/ui/join-room-form.tsx              加入介面
src/app/join/page.tsx                                        短碼入口
src/app/join/[inviteToken]/page.tsx                          邀請連結入口
src/app/api/join/route.ts                                    加入 API
src/features/rooms/server/snapshot.ts                        可恢復的完整房間快照
src/app/api/rooms/[roomId]/snapshot/route.ts                 快照 API
src/features/orders/domain/order.ts                          選項驗證、行鍵、價格型別
src/features/orders/server/orders.ts                         訂單 mutation use cases
src/app/api/rooms/[roomId]/orders/route.ts                   新增／修改訂單 API
src/app/api/rooms/[roomId]/orders/[lineId]/route.ts          刪除訂單 API
src/features/orders/ui/menu-browser.tsx                      菜單與分類
src/features/orders/ui/item-customizer.tsx                   規格／加料 bottom sheet
src/features/orders/ui/order-tabs.tsx                        菜單／大家／我的
src/features/realtime/browser/room-channel.ts                Broadcast、Presence、重連
src/features/realtime/browser/order-outbox.ts                本機未確認操作
src/features/menu/server/correct-open-menu.ts                發布後安全修正
src/features/rooms/ui/room-notices.tsx                       持久通知
src/features/orders/server/lock-room.ts                      鎖單 use case
src/features/orders/ui/order-summary.tsx                     雙視角彙整
src/app/rooms/[roomId]/page.tsx                              點餐房
src/app/rooms/[roomId]/summary/page.tsx                      鎖單結果
tests/e2e/collaborative-ordering.spec.ts                     多 context 旅程
```

## Cross-Plan Contracts

- `RoomMember`, `RoomNoticeView`, and `RoomSnapshot` live in `src/features/rooms/domain/room-snapshot.ts`.
- `SelectedOption`, `OrderLineInput`, and `OrderLineView` live in `src/features/orders/domain/order.ts`.

```ts
export interface RoomMember {
  id: string;
  nickname: string;
  role: "host" | "guest";
  online: boolean;
}

export interface SelectedOption {
  groupId: string;
  optionId: string;
}

export interface OrderLineInput {
  mutationId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  expectedVersion: number | null;
}

export interface OrderLineView {
  id: string;
  participantId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  unitPriceTwd: number;
  version: number;
}

export interface RoomNoticeView {
  id: string;
  kind: "price_changed" | "order_cancelled";
  message: string;
  affectedParticipantId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface RoomSnapshot extends MenuSnapshot {
  members: RoomMember[];
  orderLines: OrderLineView[];
  notices: RoomNoticeView[];
}
```

### Task 1: Join a Room with an Anonymous Identity

**Files:**
- Create: `src/features/participants/domain/nickname.ts`
- Test: `src/features/participants/domain/nickname.test.ts`
- Create: `src/features/participants/server/join-room.ts`
- Test: `src/features/participants/server/join-room.test.ts`
- Create: `src/features/participants/ui/join-room-form.tsx`
- Test: `src/features/participants/ui/join-room-form.test.tsx`
- Create: `src/app/join/page.tsx`
- Create: `src/app/join/[inviteToken]/page.tsx`
- Create: `src/app/api/join/route.ts`

**Interfaces:**
- Consumes: anonymous Supabase auth, room token hash and six-character code from Plan 1.
- Produces: `normalizeNickname`, `joinRoom`, `POST /api/join` returning `{ roomId, participantId }`.

- [ ] **Step 1: Write failing nickname and join tests**

Create cases that trim whitespace, count Unicode graphemes with `Intl.Segmenter`, reject 0 and 21 graphemes, treat `Amy` and `amy` as duplicates, restore the same participant for the same anonymous user, reject the 21st member, and never return the raw invite token from a short-code join.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/features/participants`

Expected: FAIL because participant modules are absent.

- [ ] **Step 3: Implement nickname normalization**

```ts
const segmenter = new Intl.Segmenter("zh-Hant", { granularity: "grapheme" });

export function normalizeNickname(input: string) {
  const display = input.trim().replace(/\s+/gu, " ");
  const length = Array.from(segmenter.segment(display)).length;
  if (length < 1 || length > 20) throw new Error("暱稱必須為 1 至 20 個字元");
  return { display, key: display.normalize("NFKC").toLocaleLowerCase("en-US") };
}
```

- [ ] **Step 4: Implement the join use case and pages**

`joinRoom` must ensure anonymous auth exists, normalize the nickname, and invoke one server RPC with either the raw high-entropy token or normalized short code. The RPC hashes tokens in PostgreSQL, checks `open`, enforces the 20-member and nickname constraints, and inserts or restores the member keyed by `(room_id, user_id)`.

The short-code page submits code and nickname together; the server creates membership but never exposes the stored token or token hash. Both pages redirect to `/rooms/{roomId}` only after the membership transaction commits.

- [ ] **Step 5: Verify join behavior**

Run:

```bash
npm test -- src/features/participants
npm run typecheck
```

Expected: all participant tests pass and typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/features/participants src/app/join src/app/api/join
git commit -m "feat: join ordering rooms anonymously"
```

### Task 2: Add Participants, Orders, Notices, and Member RLS

**Files:**
- Create: `supabase/migrations/202607170002_collaborative_ordering.sql`
- Create: `supabase/tests/collaborative_ordering.sql`
- Regenerate: `src/types/database.ts`

**Interfaces:**
- Consumes: Plan 1 room/menu tables.
- Produces: `participants`, `order_lines`, `order_line_options`, `order_mutations`, `room_notices`; RPCs `join_room`, `room_snapshot`, `upsert_order_line`, `delete_order_line`, `lock_room`.

- [ ] **Step 1: Write failing pgTAP tests**

Test table and function existence, member-only select, own-order-only writes, host-only lock, duplicate nickname rejection, 20-member cap, option-bound rejection, server price calculation, mutation idempotency, stale version rejection, and writes rejected after lock. Use separate test JWT claims for host, guest A, guest B, and outsider.

- [ ] **Step 2: Run database tests and confirm the red state**

Run: `npm run supabase -- test db`

Expected: new collaborative assertions fail because migration 002 is absent.

- [ ] **Step 3: Implement tables and constraints**

The migration must include:

```sql
create table public.participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null,
  nickname_key text not null,
  role text not null check (role in ('host', 'guest')),
  created_at timestamptz not null default now(),
  unique (room_id, user_id),
  unique (room_id, nickname_key)
);

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  item_id uuid not null references public.menu_items(id) on delete restrict,
  option_signature text not null,
  quantity integer not null check (quantity between 1 and 99),
  unit_price_twd integer not null check (unit_price_twd >= 0),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  unique (participant_id, item_id, option_signature)
);
```

Add normalized option rows, idempotency records keyed by `(participant_id, mutation_id)`, and persistent notices with optional affected participant. Backfill one `host` participant for every existing room and update `create_room()` so future rooms create the host participant in the same transaction. Every foreign-key path must prove the child belongs to the same room; enforce this with composite unique keys or RPC validation inside a transaction.

- [ ] **Step 4: Implement RLS and transactional RPCs**

Use helper functions `is_room_member(room_id)`, `is_room_host(room_id)`, and `current_participant_id(room_id)`. Direct browser mutation of order tables is denied; only `security definer` RPCs perform writes after checking `auth.uid()`, search path, room status, option bounds, item availability, version, and idempotency key.

Enable private Realtime Broadcast authorization only when `is_room_member(topic_room_id)` is true. Do not expose service-role keys or queue functions.

- [ ] **Step 5: Reset, test, and regenerate types**

Run:

```bash
npm run supabase -- db reset
npm run supabase -- test db
npm run supabase -- gen types typescript --local > src/types/database.ts
npm run typecheck
```

Expected: all pgTAP assertions pass and generated types compile.

- [ ] **Step 6: Commit**

```bash
git add supabase src/types/database.ts
git commit -m "feat: add collaborative ordering schema"
```

### Task 3: Build the Recoverable Room Snapshot

**Files:**
- Create: `src/features/rooms/server/snapshot.ts`
- Create: `src/features/rooms/domain/room-snapshot.ts`
- Test: `src/features/rooms/server/snapshot.test.ts`
- Create: `src/app/api/rooms/[roomId]/snapshot/route.ts`

**Interfaces:**
- Consumes: `room_snapshot(uuid)` RPC and Plan 1 `MenuSnapshot`.
- Produces: `getRoomSnapshot(roomId): Promise<RoomSnapshot>` and member-protected GET endpoint.

- [ ] **Step 1: Write the failing snapshot test**

Given unordered database rows, assert the output sorts categories/items/options by position, includes all members and their order lines, exposes notices relevant to everyone or the current participant, and excludes invite hashes, auth user IDs, processing metadata, and Storage paths.

- [ ] **Step 2: Run the test and confirm the red state**

Run: `npm test -- src/features/rooms/server/snapshot.test.ts`

Expected: FAIL because `snapshot.ts` is absent.

- [ ] **Step 3: Implement one validated snapshot boundary**

Create `room-snapshot.ts` from the exact Cross-Plan Contracts above. Validate the RPC payload with Zod before returning it. Use `Cache-Control: private, no-store`. A 401 response means no anonymous session, 403 means not a room member, and 410 means expired. The UI and Realtime recovery code must call this module instead of issuing separate table queries.

- [ ] **Step 4: Verify the snapshot**

Run: `npm test -- src/features/rooms/server/snapshot.test.ts`

Expected: ordering, privacy, and status tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/features/rooms/server/snapshot.ts src/features/rooms/server/snapshot.test.ts src/app/api/rooms
git commit -m "feat: expose recoverable room snapshots"
```

### Task 4: Validate and Mutate Structured Orders Atomically

**Files:**
- Create: `src/features/orders/domain/order.ts`
- Test: `src/features/orders/domain/order.test.ts`
- Create: `src/features/orders/server/orders.ts`
- Test: `src/features/orders/server/orders.test.ts`
- Create: `src/app/api/rooms/[roomId]/orders/route.ts`
- Create: `src/app/api/rooms/[roomId]/orders/[lineId]/route.ts`

**Interfaces:**
- Consumes: `upsert_order_line`, `delete_order_line`, `OrderLineInput`.
- Produces: `canonicalizeOptions`, `optionSignature`, `saveOrderLine`, `removeOrderLine`.

- [ ] **Step 1: Write failing order-domain tests**

Cover required single choice, optional single choice, optional multiple choices, unknown option, option from another item, duplicate option, quantities 0/100, deterministic signature independent of input order, base-plus-delta calculation, and same-signature merge.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/features/orders`

Expected: FAIL because order modules are absent.

- [ ] **Step 3: Implement deterministic option handling**

```ts
export function canonicalizeOptions(selected: SelectedOption[]) {
  return [...selected]
    .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.optionId.localeCompare(b.optionId));
}

export async function optionSignature(selected: SelectedOption[]) {
  const value = canonicalizeOptions(selected).map(({ optionId }) => optionId).join(":");
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
```

Place `SelectedOption`, `OrderLineInput`, and `OrderLineView` from the Cross-Plan Contracts in the same file. Treat this client signature only as a cache key. The RPC must independently canonicalize and calculate the trusted signature and price from database rows.

- [ ] **Step 4: Implement server mutations and HTTP conflict mapping**

`saveOrderLine` sends `mutationId`, current participant, item, options, quantity, and expected version to one RPC. Map domain errors to 400, stale version to 409 with a fresh line, locked room to 423, and non-member to 403. Successful responses contain the complete trusted `OrderLineView`.

- [ ] **Step 5: Verify order behavior**

Run:

```bash
npm test -- src/features/orders
npm run supabase -- test db
npm run typecheck
```

Expected: all order and database tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/features/orders src/app/api/rooms
git commit -m "feat: validate and save structured orders"
```

### Task 5: Build the Mobile Ordering Interface

**Files:**
- Create: `src/features/orders/ui/menu-browser.tsx`
- Create: `src/features/orders/ui/item-customizer.tsx`
- Create: `src/features/orders/ui/order-tabs.tsx`
- Test: `src/features/orders/ui/item-customizer.test.tsx`
- Test: `src/features/orders/ui/order-tabs.test.tsx`
- Create: `src/app/rooms/[roomId]/page.tsx`

**Interfaces:**
- Consumes: `RoomSnapshot`, `saveOrderLine`, `removeOrderLine`.
- Produces: accessible category navigation, option selection bottom sheet, `菜單／大家點了什麼／我的點餐` views.

- [ ] **Step 1: Write failing component tests**

Assert category navigation, group totals on item cards, required-option errors, live unit-price preview, 1–99 quantity stepper, add/update/remove behavior, current member highlighting, and host-only end-order button. Use user-event; do not test implementation state.

- [ ] **Step 2: Run component tests and confirm the red state**

Run: `npm test -- src/features/orders/ui`

Expected: FAIL because ordering components are absent.

- [ ] **Step 3: Implement the item customizer**

Use native radio inputs when `maxSelect = 1` and checkboxes otherwise. Disable submit until all `minSelect` requirements pass. The displayed preview may calculate locally, but submit renders the server-returned price. Keep focus inside the bottom sheet, return focus to the originating item card, and support Escape.

- [ ] **Step 4: Implement the room page and tabs**

The server component loads one snapshot. The client shell owns the current snapshot, pending mutations, and selected tab. Item cards show base or `起` price and aggregate room quantity. The bottom dock shows current member count and amount. No toast is emitted for normal peer changes; changed rows receive a temporary non-motion-dependent highlight.

- [ ] **Step 5: Verify the ordering UI**

Run:

```bash
npm test -- src/features/orders/ui
npm run lint
npm run typecheck
```

Expected: all component tests, lint, and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add src/features/orders/ui src/app/rooms
git commit -m "feat: add mobile collaborative ordering UI"
```

### Task 6: Synchronize Changes and Recover Offline Mutations

**Files:**
- Create: `src/features/realtime/browser/room-channel.ts`
- Test: `src/features/realtime/browser/room-channel.test.ts`
- Create: `src/features/realtime/browser/order-outbox.ts`
- Test: `src/features/realtime/browser/order-outbox.test.ts`
- Modify: `src/app/rooms/[roomId]/page.tsx`

**Interfaces:**
- Consumes: private room Broadcast topic, Presence, snapshot endpoint, idempotent order APIs.
- Produces: `connectRoomChannel`, `OrderOutbox`, reconnect sequence `snapshot → replay → subscribe`.

- [ ] **Step 1: Write failing channel and outbox tests**

Cover join/leave Presence, one refetch for a burst of Broadcast events, channel teardown, persisted pending operations, replay order, successful deletion, 409 rebase, locked-room discard with user-visible reason, and duplicate mutation IDs not replayed twice.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/features/realtime`

Expected: FAIL because Realtime modules are absent.

- [ ] **Step 3: Implement Realtime as invalidation**

Subscribe to private topic `room:{roomId}` and Presence key `participantId`. Broadcast payload contains only `{ roomId, version, entity, action }`; on a newer version, debounce a full snapshot fetch by 100 ms. Never patch trusted price or membership directly from a Broadcast payload.

- [ ] **Step 4: Implement the local outbox**

Persist entries under `order-outbox:{roomId}:{participantId}` as JSON with schema version 1. Each entry contains the complete `OrderLineInput` and creation time. On reconnect: fetch snapshot, stop if not `open`, replay in creation order, resolve 409 using latest line version, then subscribe. Show `同步中`, `離線`, and `無法同步：點餐已結束` states.

- [ ] **Step 5: Verify recovery**

Run:

```bash
npm test -- src/features/realtime
npm test -- src/features/orders/ui
```

Expected: all Realtime and ordering UI tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/features/realtime src/app/rooms
git commit -m "feat: synchronize rooms and recover offline orders"
```

### Task 7: Correct Published Menus and Persist Impact Notices

**Files:**
- Create: `src/features/menu/server/correct-open-menu.ts`
- Test: `src/features/menu/server/correct-open-menu.test.ts`
- Create: `src/features/rooms/ui/room-notices.tsx`
- Test: `src/features/rooms/ui/room-notices.test.tsx`
- Modify: `src/features/menu/ui/menu-review-editor.tsx`
- Modify: `supabase/migrations/202607170002_collaborative_ordering.sql`

**Interfaces:**
- Consumes: open-room menu records and affected orders.
- Produces: `correctOpenMenu(command)`, persistent `RoomNoticeView` records, safe cancellation confirmation.

- [ ] **Step 1: Write failing correction tests**

Cover label/category changes without order changes, price changes that recalculate all affected lines, deletion blocked when orders exist, confirmed deletion cancelling affected lines, participant-specific notices, and every correction rejected after lock.

- [ ] **Step 2: Run tests and confirm the red state**

Run: `npm test -- src/features/menu/server/correct-open-menu.test.ts src/features/rooms/ui/room-notices.test.tsx`

Expected: FAIL because correction use case and notices are absent.

- [ ] **Step 3: Implement one correction transaction**

The transaction must lock the room and affected menu rows, verify host and `open`, calculate impact, require an exact `confirmAffectedLineIds` set for destructive edits, mutate menu, recalculate or cancel orders, insert notices, increment room version, and broadcast after commit. A mismatched confirmation set returns 409 with the new impact preview.

- [ ] **Step 4: Render persistent notices**

Show unread price and cancellation notices after snapshot load, including affected item and old/new amount. Mark read per participant without deleting the notice. Normal name/category edits need no interruption.

- [ ] **Step 5: Verify corrections**

Run:

```bash
npm test -- src/features/menu/server/correct-open-menu.test.ts src/features/rooms/ui/room-notices.test.tsx
npm run supabase -- test db
```

Expected: correction, notice, and database tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/features/menu src/features/rooms supabase
git commit -m "feat: safely correct published menus"
```

### Task 8: Lock Orders, Summarize, and Prove Multi-User Behavior

**Files:**
- Create: `src/features/orders/server/lock-room.ts`
- Test: `src/features/orders/server/lock-room.test.ts`
- Create: `src/features/orders/ui/order-summary.tsx`
- Test: `src/features/orders/ui/order-summary.test.tsx`
- Create: `src/app/rooms/[roomId]/summary/page.tsx`
- Create: `tests/e2e/collaborative-ordering.spec.ts`

**Interfaces:**
- Consumes: `lock_room(uuid)`, final room snapshot.
- Produces: host-only lock, `byItem` and `byParticipant` summaries, complete multi-context E2E evidence.

- [ ] **Step 1: Write failing lock and summary tests**

Assert guests cannot lock, host double confirmation, only pre-commit order writes included, late writes rejected, pending outbox discarded, same item/options aggregated, different options separate, participant totals and grand total equal, and locked menu is read-only.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/features/orders/server/lock-room.test.ts src/features/orders/ui/order-summary.test.tsx`

Expected: FAIL because lock and summary modules are absent.

- [ ] **Step 3: Implement lock and summary projection**

`lock_room` uses a row lock, verifies host and `open`, sets `locked_at`, `expires_at = locked_at + interval '24 hours'`, increments version, and returns the final snapshot from the same transaction. Build both summaries from that returned data; calculate `grandTotalTwd` once from order lines and assert both projections equal it.

- [ ] **Step 4: Write the multi-context E2E test**

Use one host and three guest browser contexts. Join with unique nicknames, select different options, assert everyone sees attribution and totals, disconnect/reconnect one guest with a pending mutation, apply a host price correction, lock while another context attempts a write, and verify both final summary tabs after reload.

- [ ] **Step 5: Run complete collaborative verification**

Run:

```bash
npm test
npm run supabase -- test db
npm run test:e2e -- tests/e2e/collaborative-ordering.spec.ts --project=mobile-chrome
npm run lint
npm run typecheck
npm run build
```

Expected: zero failures; final summary totals are identical in UI and database assertions.

- [ ] **Step 6: Commit**

```bash
git add src/features/orders src/app/rooms tests/e2e/collaborative-ordering.spec.ts
git commit -m "feat: lock and summarize collaborative orders"
```
