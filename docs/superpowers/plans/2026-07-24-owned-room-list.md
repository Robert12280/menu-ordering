# Owned Room List and Resume Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 讓同一匿名瀏覽器工作階段的房主在首頁看見自己尚未到期的房間，並依最新狀態返回辨識、校對或點餐流程。

**Architecture:** 使用既有 user-scoped Supabase client 與 `host_select_room` RLS 直接查詢房主房間，不建立 localStorage 索引或新的列表 API。首頁以 server component 載入列表；所有返回連結先進入 `/rooms/[roomId]/resume`，由該頁重新判斷狀態，只有辨識中的流程交給 client component 輪詢既有 recognition endpoint。

**Tech Stack:** Next.js 16 App Router、React 19、TypeScript、Supabase SSR/RLS、Vitest、Testing Library、Playwright

## Global Constraints

- 沿用現有 Supabase 匿名登入，不新增正式帳號或跨裝置同步。
- 首頁讀取列表不得呼叫 `signInAnonymously()`。
- 不新增 localStorage 房間索引，也不使用 service-role client 取得房主列表。
- 列表排除 `status = expired` 或 `expires_at <= now()` 的房間。
- 未授權與不存在的返回網址使用相同 not-found 結果。
- 狀態以繁體中文文字呈現，不可只靠顏色傳達。
- 未完成上傳的本機檔案不在恢復範圍內。
- 所有 production code 必須先有會因缺少該行為而失敗的測試。

---

## File Map

- Create `src/features/rooms/domain/owned-room.ts`: 房主列表的 view model、狀態文案與資料列轉換。
- Create `src/features/rooms/server/owned-rooms.ts`: 經 RLS 列出及讀取單一房主房間。
- Create `src/features/rooms/server/owned-rooms.test.ts`: 查詢、安全邊界、到期過濾及排序測試。
- Create `src/features/rooms/ui/owned-room-list.tsx`: 首頁房間列表的語意與空／錯誤狀態。
- Create `src/features/rooms/ui/owned-room-list.test.tsx`: 列表呈現與連結測試。
- Modify `src/app/page.tsx`: server-side 載入房間列表並隔離列表錯誤。
- Modify `src/app/page.test.tsx`: 首頁成功、空列表與查詢失敗測試。
- Modify `src/app/globals.css`: 房間列表與恢復進度的可讀、可操作樣式。
- Modify `src/features/menu/server/recognition-progress.ts`: recognition response 增加 `roomStatus`。
- Modify `src/features/menu/server/recognition-progress.test.ts`: 鎖定新增 contract。
- Modify `src/app/api/rooms/[roomId]/recognition/route.ts`: 未登入與 RLS 隱藏房間使用相同安全回應。
- Modify `src/app/api/rooms/[roomId]/recognition/route.test.ts`: 鎖定 progress route contract 與安全錯誤。
- Create `src/features/menu/ui/recognition-resume.tsx`: 恢復進度、可見性控制、退避重試與狀態轉向。
- Create `src/features/menu/ui/recognition-resume.test.tsx`: client polling 行為測試。
- Create `src/app/rooms/[roomId]/resume/page.tsx`: 統一返回入口及 server redirects。
- Create `src/app/rooms/[roomId]/resume/page.test.tsx`: 各房間狀態、到期與存取錯誤測試。
- Create `tests/e2e/owned-room-resume.spec.ts`: 真實匿名工作階段的房主可見性與隔離驗收。

---

### Task 1: 房主房間查詢邊界

**Files:**

- Create: `src/features/rooms/domain/owned-room.ts`
- Create: `src/features/rooms/server/owned-rooms.ts`
- Create: `src/features/rooms/server/owned-rooms.test.ts`

**Interfaces:**

- Consumes: `createUserScopedSupabaseClient(): Promise<SupabaseClient<Database>>`、既有 `RoomStatus`。
- Produces:
  - `OwnedRoomSummary`
  - `OWNED_ROOM_STATUS_LABELS`
  - `listOwnedRooms(options?): Promise<OwnedRoomSummary[]>`
  - `getOwnedRoom(roomId, options?): Promise<OwnedRoomSummary>`
  - `OwnedRoomAccessError`，code 為 `"not_found" | "query_failed"`

- [ ] **Step 1: 寫出列表與單一房間讀取的失敗測試**

建立 `src/features/rooms/server/owned-rooms.test.ts`。使用可等待的 query builder fake，明確測試：

```typescript
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOwnedRoom,
  listOwnedRooms,
  OwnedRoomAccessError,
} from "./owned-rooms";

const NOW = new Date("2026-07-24T04:00:00.000Z");
const ROOM_ID = "10000000-0000-4000-8000-000000000001";

function queryResult<T>(result: T) {
  const builder = {} as {
    neq: ReturnType<typeof vi.fn>;
    gt: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    order: ReturnType<typeof vi.fn>;
    maybeSingle: ReturnType<typeof vi.fn>;
    then(
      resolve: (value: T) => unknown,
      reject: (reason: unknown) => unknown,
    ): Promise<unknown>;
  };
  builder.neq = vi.fn(() => builder);
  builder.gt = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.order = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(async () => result);
  builder.then = (resolve, reject) =>
    Promise.resolve(result).then(resolve, reject);
  return builder;
}

function clientFor<T>(builder: T) {
  const signInAnonymously = vi.fn();
  return {
    client: {
      auth: { signInAnonymously },
      from: vi.fn(() => ({ select: vi.fn(() => builder) })),
    },
    signInAnonymously,
  };
}

describe("owned rooms", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps RLS-scoped rows and asks Supabase for active rooms in stable order", async () => {
    const builder = queryResult({
      data: [{
        id: ROOM_ID,
        code: "ABC234",
        status: "recognizing",
        created_at: "2026-07-24T01:00:00.000Z",
        last_activity_at: "2026-07-24T03:00:00.000Z",
        expires_at: "2026-07-25T03:00:00.000Z",
      }],
      error: null,
    });
    const { client, signInAnonymously } = clientFor(builder);

    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .resolves.toEqual([{
        id: ROOM_ID,
        code: "ABC234",
        status: "recognizing",
        createdAt: "2026-07-24T01:00:00.000Z",
        lastActivityAt: "2026-07-24T03:00:00.000Z",
        expiresAt: "2026-07-25T03:00:00.000Z",
      }]);
    expect(builder.neq).toHaveBeenCalledWith("status", "expired");
    expect(builder.gt).toHaveBeenCalledWith("expires_at", NOW.toISOString());
    expect(builder.order).toHaveBeenNthCalledWith(
      1, "last_activity_at", { ascending: false },
    );
    expect(builder.order).toHaveBeenNthCalledWith(
      2, "created_at", { ascending: false },
    );
    expect(builder.order).toHaveBeenNthCalledWith(
      3, "id", { ascending: false },
    );
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("returns an empty list for the anonymous RLS result without signing in", async () => {
    const builder = queryResult({ data: [], error: null });
    const { client, signInAnonymously } = clientFor(builder);
    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .resolves.toEqual([]);
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("maps query failures without leaking the database error", async () => {
    const builder = queryResult({ data: null, error: { code: "42501" } });
    const { client } = clientFor(builder);
    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .rejects.toEqual(new OwnedRoomAccessError("query_failed"));
  });

  it("loads one RLS-visible room, including expired status for the resume page", async () => {
    const builder = queryResult({
      data: {
        id: ROOM_ID,
        code: "ABC234",
        status: "expired",
        created_at: "2026-07-23T01:00:00.000Z",
        last_activity_at: "2026-07-23T02:00:00.000Z",
        expires_at: "2026-07-24T02:00:00.000Z",
      },
      error: null,
    });
    const { client } = clientFor(builder);
    await expect(getOwnedRoom(ROOM_ID, { client: client as never }))
      .resolves.toMatchObject({ id: ROOM_ID, status: "expired" });
    expect(builder.eq).toHaveBeenCalledWith("id", ROOM_ID);
  });

  it("uses the same not-found result for an invalid id and an RLS-hidden room", async () => {
    const hidden = queryResult({ data: null, error: null });
    const { client } = clientFor(hidden);
    await expect(getOwnedRoom(ROOM_ID, { client: client as never }))
      .rejects.toEqual(new OwnedRoomAccessError("not_found"));
    await expect(getOwnedRoom("not-a-uuid", { client: client as never }))
      .rejects.toEqual(new OwnedRoomAccessError("not_found"));
  });
});
```

- [ ] **Step 2: 執行測試，確認因模組尚未存在而失敗**

Run:

```bash
npm test -- src/features/rooms/server/owned-rooms.test.ts
```

Expected: FAIL，訊息包含無法解析 `./owned-rooms`。

- [ ] **Step 3: 實作 domain view model**

建立 `src/features/rooms/domain/owned-room.ts`：

```typescript
import type { RoomStatus } from "./room";

export interface OwnedRoomSummary {
  id: string;
  code: string;
  status: RoomStatus;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export const OWNED_ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  draft: "準備中",
  recognizing: "辨識中",
  reviewing: "待校對",
  open: "開放點餐",
  locked: "已鎖單",
  expired: "已到期",
};

export interface OwnedRoomRow {
  id: string;
  code: string;
  status: RoomStatus;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
}

export function toOwnedRoomSummary(row: OwnedRoomRow): OwnedRoomSummary {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at,
    expiresAt: row.expires_at,
  };
}
```

- [ ] **Step 4: 實作 user-scoped 查詢**

建立 `src/features/rooms/server/owned-rooms.ts`：

```typescript
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  toOwnedRoomSummary,
  type OwnedRoomRow,
  type OwnedRoomSummary,
} from "@/features/rooms/domain/owned-room";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type OwnedRoomClient = SupabaseClient<Database>;
const ROOM_COLUMNS =
  "id, code, status, created_at, last_activity_at, expires_at" as const;

export class OwnedRoomAccessError extends Error {
  constructor(readonly code: "not_found" | "query_failed") {
    super(code);
    this.name = "OwnedRoomAccessError";
  }
}

export async function listOwnedRooms(options: {
  client?: OwnedRoomClient;
  now?: Date;
} = {}): Promise<OwnedRoomSummary[]> {
  const client = options.client ?? await createUserScopedSupabaseClient();
  const now = options.now ?? new Date();
  const { data, error } = await client
    .from("rooms")
    .select(ROOM_COLUMNS)
    .neq("status", "expired")
    .gt("expires_at", now.toISOString())
    .order("last_activity_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new OwnedRoomAccessError("query_failed");
  return ((data ?? []) as OwnedRoomRow[]).map(toOwnedRoomSummary);
}

export async function getOwnedRoom(
  roomId: string,
  options: { client?: OwnedRoomClient } = {},
): Promise<OwnedRoomSummary> {
  if (!z.string().uuid().safeParse(roomId).success) {
    throw new OwnedRoomAccessError("not_found");
  }
  const client = options.client ?? await createUserScopedSupabaseClient();
  const { data, error } = await client
    .from("rooms")
    .select(ROOM_COLUMNS)
    .eq("id", roomId)
    .maybeSingle();
  if (error) throw new OwnedRoomAccessError("query_failed");
  if (!data) throw new OwnedRoomAccessError("not_found");
  return toOwnedRoomSummary(data as OwnedRoomRow);
}
```

- [ ] **Step 5: 執行測試與型別檢查**

Run:

```bash
npm test -- src/features/rooms/server/owned-rooms.test.ts
npm run typecheck
```

Expected: owned-room tests PASS；TypeScript 無錯誤。

- [ ] **Step 6: 提交查詢邊界**

```bash
git add src/features/rooms/domain/owned-room.ts src/features/rooms/server/owned-rooms.ts src/features/rooms/server/owned-rooms.test.ts
git commit -m "feat: query rooms owned by current host"
```

---

### Task 2: 首頁「我的房間」列表

**Files:**

- Create: `src/features/rooms/ui/owned-room-list.tsx`
- Create: `src/features/rooms/ui/owned-room-list.test.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/app/page.test.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**

- Consumes: `OwnedRoomSummary`、`OWNED_ROOM_STATUS_LABELS`、`listOwnedRooms()`.
- Produces: `OwnedRoomList({ rooms, unavailable })` 與首頁 `/rooms/[roomId]/resume` 連結。

- [ ] **Step 1: 先寫列表的呈現測試**

建立 `src/features/rooms/ui/owned-room-list.test.tsx`：

```tsx
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OwnedRoomList } from "./owned-room-list";

const room = {
  id: "10000000-0000-4000-8000-000000000001",
  code: "ABC234",
  status: "recognizing" as const,
  createdAt: "2026-07-24T01:00:00.000Z",
  lastActivityAt: "2026-07-24T03:00:00.000Z",
  expiresAt: "2026-07-25T03:00:00.000Z",
};

describe("OwnedRoomList", () => {
  afterEach(cleanup);

  it("renders a labelled semantic list with status and resume link", () => {
    render(<OwnedRoomList rooms={[room]} unavailable={false} />);
    const region = screen.getByRole("region", { name: "我的房間" });
    const item = within(region).getByRole("listitem");
    expect(item).toHaveTextContent("ABC234");
    expect(item).toHaveTextContent("辨識中");
    expect(within(item).getByRole("link", { name: "回到房間 ABC234" }))
      .toHaveAttribute("href", `/rooms/${room.id}/resume`);
    expect(within(item).getByText(/建立於/u).closest("time"))
      .toHaveAttribute("datetime", room.createdAt);
  });

  it("renders an empty state", () => {
    render(<OwnedRoomList rooms={[]} unavailable={false} />);
    expect(screen.getByText("你還沒有建立可返回的房間。")).toBeVisible();
  });

  it("renders a safe local error without a list", () => {
    render(<OwnedRoomList rooms={[]} unavailable />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "目前無法載入你的房間，請稍後再試。",
    );
    expect(screen.queryByRole("list")).toBeNull();
  });
});
```

- [ ] **Step 2: 執行列表測試，確認缺少元件**

Run:

```bash
npm test -- src/features/rooms/ui/owned-room-list.test.tsx
```

Expected: FAIL，訊息包含無法解析 `./owned-room-list`。

- [ ] **Step 3: 實作列表元件**

建立 `src/features/rooms/ui/owned-room-list.tsx`：

```tsx
import Link from "next/link";
import {
  OWNED_ROOM_STATUS_LABELS,
  type OwnedRoomSummary,
} from "@/features/rooms/domain/owned-room";

const createdAtFormatter = new Intl.DateTimeFormat("zh-TW", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Taipei",
});

export function OwnedRoomList({
  rooms,
  unavailable,
}: {
  rooms: OwnedRoomSummary[];
  unavailable: boolean;
}) {
  return (
    <section className="owned-rooms" aria-labelledby="owned-rooms-title">
      <h2 id="owned-rooms-title">我的房間</h2>
      {unavailable ? (
        <p role="alert">目前無法載入你的房間，請稍後再試。</p>
      ) : rooms.length === 0 ? (
        <p>你還沒有建立可返回的房間。</p>
      ) : (
        <ul>
          {rooms.map((room) => (
            <li key={room.id}>
              <div>
                <strong>房間 {room.code}</strong>
                <span>{OWNED_ROOM_STATUS_LABELS[room.status]}</span>
                <time dateTime={room.createdAt}>
                  建立於 {createdAtFormatter.format(new Date(room.createdAt))}
                </time>
              </div>
              <Link
                className="secondary-action"
                href={`/rooms/${room.id}/resume`}
                aria-label={`回到房間 ${room.code}`}
              >
                回到房間
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

- [ ] **Step 4: 執行列表測試，確認通過**

Run:

```bash
npm test -- src/features/rooms/ui/owned-room-list.test.tsx
```

Expected: 3 tests PASS。

- [ ] **Step 5: 先把首頁測試改成 async server page，加入成功與降級案例**

將 `src/app/page.test.tsx` 改為 hoist/mock `listOwnedRooms`，並加入：

```tsx
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listOwnedRooms } = vi.hoisted(() => ({ listOwnedRooms: vi.fn() }));
vi.mock("@/features/rooms/server/owned-rooms", () => ({ listOwnedRooms }));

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
    listOwnedRooms.mockRejectedValue(new Error("database detail"));
    render(await HomePage());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "目前無法載入你的房間，請稍後再試。",
    );
    expect(screen.getByRole("link", { name: "拍攝或上傳菜單" }))
      .toBeVisible();
    expect(screen.queryByText("database detail")).toBeNull();
  });
});
```

- [ ] **Step 6: 執行首頁測試，確認因頁面尚未載入列表而失敗**

Run:

```bash
npm test -- src/app/page.test.tsx
```

Expected: FAIL，空狀態與房間內容找不到。

- [ ] **Step 7: 將首頁改成 server-side 載入並局部降級**

修改 `src/app/page.tsx`，保留既有三個 Link，並加入以下資料載入與列表：

```tsx
import Link from "next/link";
import type { OwnedRoomSummary } from "@/features/rooms/domain/owned-room";
import { listOwnedRooms } from "@/features/rooms/server/owned-rooms";
import { OwnedRoomList } from "@/features/rooms/ui/owned-room-list";

export default async function HomePage() {
  let rooms: OwnedRoomSummary[] = [];
  let roomListUnavailable = false;
  try {
    rooms = await listOwnedRooms();
  } catch {
    roomListUnavailable = true;
  }

  return (
    <main className="page-shell">
      <p className="eyebrow">臨時聚餐點餐房</p>
      <h1>一起點餐，不再漏單</h1>
      <p>拍下紙本菜單，校對後分享給同桌朋友。</p>
      <Link className="primary-action" href="/rooms/new">
        拍攝或上傳菜單
      </Link>
      <Link className="secondary-action" href="/join">
        輸入房間代碼
      </Link>
      <OwnedRoomList rooms={rooms} unavailable={roomListUnavailable} />
      <Link className="privacy-action" href="/privacy">
        隱私說明
      </Link>
    </main>
  );
}
```

- [ ] **Step 8: 加入列表樣式**

在 `src/app/globals.css` 的首頁 action styles 後加入：

```css
.owned-rooms {
  display: grid;
  margin-block-start: 1rem;
  gap: 0.75rem;
}

.owned-rooms h2 {
  margin: 0;
}

.owned-rooms ul {
  display: grid;
  margin: 0;
  padding: 0;
  gap: 0.75rem;
  list-style: none;
}

.owned-rooms li {
  display: grid;
  padding: 1rem;
  border: 1px solid #d6cfc1;
  border-radius: 0.75rem;
  gap: 0.75rem;
  background: #ffffff;
}

.owned-rooms li > div {
  display: grid;
  gap: 0.25rem;
}

.owned-rooms time {
  color: #52606d;
  font-size: 0.875rem;
}
```

- [ ] **Step 9: 執行相關測試與型別檢查**

Run:

```bash
npm test -- src/features/rooms/ui/owned-room-list.test.tsx src/app/page.test.tsx
npm run typecheck
```

Expected: 6 tests PASS；TypeScript 無錯誤。

- [ ] **Step 10: 提交首頁列表**

```bash
git add src/features/rooms/ui/owned-room-list.tsx src/features/rooms/ui/owned-room-list.test.tsx src/app/page.tsx src/app/page.test.tsx src/app/globals.css
git commit -m "feat: show owned rooms on home page"
```

---

### Task 3: 可恢復的辨識進度

**Files:**

- Modify: `src/features/menu/server/recognition-progress.ts`
- Modify: `src/features/menu/server/recognition-progress.test.ts`
- Modify: `src/app/api/rooms/[roomId]/recognition/route.ts`
- Modify: `src/app/api/rooms/[roomId]/recognition/route.test.ts`
- Create: `src/features/menu/ui/recognition-resume.tsx`
- Create: `src/features/menu/ui/recognition-resume.test.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**

- Consumes: `GET /api/rooms/[roomId]/recognition`。
- Produces:
  - `HostRecognitionProgress.roomStatus: RoomStatus`
  - `RecognitionResume({ initialProgress })`

- [ ] **Step 1: 先鎖定 recognition response 的 `roomStatus`**

在 `src/features/menu/server/recognition-progress.test.ts` 第一個成功案例期望值加入：

```typescript
roomStatus: "reviewing",
```

並新增一個非終止狀態案例：

```typescript
it("reports the current room status while recognition is active", async () => {
  mocks.roomMaybeSingle.mockResolvedValue({
    data: { id: ROOM_ID, status: "recognizing" },
    error: null,
  });
  mocks.jobOrder.mockResolvedValue({
    data: [{
      id: "40000000-0000-4000-8000-000000000004",
      image_id: "20000000-0000-4000-8000-000000000002",
      status: "processing",
      attempt_count: 1,
    }, {
      id: "50000000-0000-4000-8000-000000000005",
      image_id: "30000000-0000-4000-8000-000000000003",
      status: "queued",
      attempt_count: 0,
    }],
    error: null,
  });

  await expect(loadRecognitionProgress(ROOM_ID)).resolves.toMatchObject({
    roomStatus: "recognizing",
    allTerminal: false,
    reviewReady: false,
  });
});
```

- [ ] **Step 2: 執行測試，確認缺少 `roomStatus`**

Run:

```bash
npm test -- src/features/menu/server/recognition-progress.test.ts
```

Expected: FAIL，received object 不含 `roomStatus`。

- [ ] **Step 3: 擴充 progress contract**

在 `src/features/menu/server/recognition-progress.ts`：

```typescript
import type { RoomStatus } from "@/features/rooms/domain/room";

export interface HostRecognitionProgress {
  roomId: string;
  roomStatus: RoomStatus;
  pages: HostRecognitionPage[];
  allTerminal: boolean;
  reviewReady: boolean;
}
```

回傳物件加入：

```typescript
roomStatus: roomResult.data.status,
```

- [ ] **Step 4: 執行 server progress 測試，確認通過**

Run:

```bash
npm test -- src/features/menu/server/recognition-progress.test.ts
```

Expected: 全部 PASS。

- [ ] **Step 5: 鎖定 recognition route 的 contract 與不洩漏錯誤**

在 `src/app/api/rooms/[roomId]/recognition/route.test.ts`：

```typescript
const progress = {
  roomId: ROOM_ID,
  roomStatus: "recognizing",
  pages: [],
  allTerminal: false,
  reviewReady: false,
};
```

將 unauthorized 期望改為與 hidden room 完全相同：

```typescript
expect(unauthorized.status).toBe(404);
await expect(unauthorized.json()).resolves.toEqual({
  error: { code: "room_not_found" },
});
```

Run:

```bash
npm test -- src/app/api/rooms/'[roomId]'/recognition/route.test.ts
```

Expected: FAIL，現況 unauthorized 為 401。

- [ ] **Step 6: 統一未登入與隱藏房間的安全回應**

修改 `src/app/api/rooms/[roomId]/recognition/route.ts` 的 `safeError`：

```typescript
function safeError(error: unknown) {
  if (
    error instanceof RecognitionProgressError &&
    (error.code === "unauthorized" || error.code === "not_found")
  ) {
    return NextResponse.json(
      { error: { code: "room_not_found" } },
      { status: 404 },
    );
  }
  return NextResponse.json(
    { error: { code: "recognition_progress_failed" } },
    { status: 500 },
  );
}
```

Run:

```bash
npm test -- src/app/api/rooms/'[roomId]'/recognition/route.test.ts
```

Expected: route tests PASS。

- [ ] **Step 7: 先寫恢復元件的輪詢與導向測試**

建立 `src/features/menu/ui/recognition-resume.test.tsx`，使用 fake timers 與 mocked router，至少包含：

```tsx
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

import type { HostRecognitionProgress } from "../server/recognition-progress";
import { RecognitionResume } from "./recognition-resume";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const activeProgress: HostRecognitionProgress = {
  roomId: ROOM_ID,
  roomStatus: "recognizing",
  pages: [{
    imageId: "20000000-0000-4000-8000-000000000002",
    jobId: "30000000-0000-4000-8000-000000000003",
    position: 0,
    status: "processing",
    attempts: 1,
  }],
  allTerminal: false,
  reviewReady: false,
};

describe("RecognitionResume", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders safe initial page progress", () => {
    render(<RecognitionResume initialProgress={activeProgress} />);
    const item = screen.getByTestId("recognition-page-1");
    expect(item).toHaveTextContent("處理中");
    expect(item).toHaveTextContent("嘗試 1 次");
    expect(item).not.toHaveAttribute("data-path");
  });

  it("polls to reviewing and offers the review link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ...activeProgress,
      roomStatus: "reviewing",
      pages: [{ ...activeProgress.pages[0], status: "completed" }],
      allTerminal: true,
      reviewReady: true,
    }), { status: 200 })));
    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("link", { name: "檢查辨識結果" }))
      .toHaveAttribute("href", `/rooms/${ROOM_ID}/review`);
  });

  it("keeps known progress and retries a temporary failure with backoff", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(JSON.stringify(activeProgress), {
        status: 200,
      }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(screen.getByTestId("recognition-page-1")).toHaveTextContent("處理中");
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pauses while hidden and refreshes when visible again", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(activeProgress), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(fetchMock).not.toHaveBeenCalled();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("moves an already published or locked room to ordering", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ...activeProgress,
      roomStatus: "open",
    }), { status: 200 })));
    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(replace).toHaveBeenCalledWith(`/rooms/${ROOM_ID}`);
  });

  it("explains when a draft has no server work to resume", () => {
    render(<RecognitionResume initialProgress={{
      ...activeProgress,
      roomStatus: "draft",
      pages: [],
    }} />);
    expect(screen.getByText("這個房間沒有可恢復的辨識工作。")).toBeVisible();
    expect(screen.getByRole("link", { name: "重新建立房間" }))
      .toHaveAttribute("href", "/rooms/new");
  });
});
```

- [ ] **Step 8: 執行 client 測試，確認缺少元件**

Run:

```bash
npm test -- src/features/menu/ui/recognition-resume.test.tsx
```

Expected: FAIL，訊息包含無法解析 `./recognition-resume`。

- [ ] **Step 9: 實作恢復元件**

建立 `src/features/menu/ui/recognition-resume.tsx`。完整行為核心如下；輪詢只接受安全的 progress contract，不呈現後端錯誤細節：

```tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type {
  HostRecognitionProgress,
  HostRecognitionStatus,
} from "../server/recognition-progress";

const STATUS_LABELS: Record<HostRecognitionStatus, string> = {
  queued: "等待中",
  processing: "處理中",
  completed: "已完成",
  failed: "失敗",
};

function isActive(status: HostRecognitionProgress["roomStatus"]) {
  return status === "draft" || status === "recognizing";
}

export function RecognitionResume({
  initialProgress,
}: {
  initialProgress: HostRecognitionProgress;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState(initialProgress);
  const [updateFailed, setUpdateFailed] = useState(false);

  useEffect(() => {
    if (!isActive(initialProgress.roomStatus)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (delay: number) => {
      timer = setTimeout(() => void poll(delay), delay);
    };
    const poll = async (retryDelay: number) => {
      if (cancelled || document.hidden) return;
      try {
        const response = await fetch(
          `/api/rooms/${initialProgress.roomId}/recognition`,
        );
        if (!response.ok) throw new Error("progress_failed");
        const next = await response.json() as HostRecognitionProgress;
        if (cancelled) return;
        setProgress(next);
        setUpdateFailed(false);
        if (next.roomStatus === "open" || next.roomStatus === "locked") {
          router.replace(`/rooms/${initialProgress.roomId}`);
        } else if (isActive(next.roomStatus)) {
          schedule(500);
        }
      } catch {
        if (cancelled) return;
        setUpdateFailed(true);
        schedule(Math.min(retryDelay * 2, 2_000));
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
      } else {
        if (timer) clearTimeout(timer);
        void poll(500);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!document.hidden) schedule(500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [initialProgress.roomId, initialProgress.roomStatus, router]);

  if (progress.pages.length === 0) {
    return (
      <div className="recognition-resume">
        <p>這個房間沒有可恢復的辨識工作。</p>
        <Link className="primary-action" href="/rooms/new">重新建立房間</Link>
      </div>
    );
  }

  return (
    <section
      className="recognition-resume"
      aria-label="菜單辨識進度"
      aria-live="polite"
    >
      {updateFailed ? (
        <p role="alert">進度暫時無法更新，將自動重試。</p>
      ) : null}
      <ol>
        {progress.pages.map((page) => (
          <li
            key={page.imageId}
            data-testid={`recognition-page-${page.position + 1}`}
            data-status={page.status}
            data-attempt-count={page.attempts}
          >
            <strong>第 {page.position + 1} 頁</strong>
            <span>{STATUS_LABELS[page.status]}</span>
            <span>嘗試 {page.attempts} 次</span>
          </li>
        ))}
      </ol>
      {progress.roomStatus === "reviewing" && progress.reviewReady ? (
        <Link
          className="primary-action"
          href={`/rooms/${progress.roomId}/review`}
        >
          檢查辨識結果
        </Link>
      ) : null}
    </section>
  );
}
```

- [ ] **Step 10: 加入恢復頁元件樣式**

在 `src/app/globals.css` 加入：

```css
.recognition-resume,
.recognition-resume ol {
  display: grid;
  gap: 0.75rem;
}

.recognition-resume ol {
  margin: 0;
  padding: 0;
  list-style: none;
}

.recognition-resume li {
  display: grid;
  padding: 1rem;
  border: 1px solid #d6cfc1;
  border-radius: 0.75rem;
  gap: 0.25rem;
  background: #ffffff;
}

.recognition-resume [role="alert"] {
  color: #9b1c1c;
  font-weight: 700;
}
```

- [ ] **Step 11: 執行 progress 測試與型別檢查**

Run:

```bash
npm test -- src/features/menu/server/recognition-progress.test.ts src/app/api/rooms/'[roomId]'/recognition/route.test.ts src/features/menu/ui/recognition-resume.test.tsx src/features/menu/ui/menu-upload-form.test.tsx
npm run typecheck
```

Expected: 全部 PASS；既有上傳頁輪詢未回歸；TypeScript 無錯誤。

- [ ] **Step 12: 提交辨識恢復元件**

```bash
git add src/features/menu/server/recognition-progress.ts src/features/menu/server/recognition-progress.test.ts src/app/api/rooms/'[roomId]'/recognition/route.ts src/app/api/rooms/'[roomId]'/recognition/route.test.ts src/features/menu/ui/recognition-resume.tsx src/features/menu/ui/recognition-resume.test.tsx src/app/globals.css
git commit -m "feat: resume room recognition progress"
```

---

### Task 4: 統一房間返回入口

**Files:**

- Create: `src/app/rooms/[roomId]/resume/page.tsx`
- Create: `src/app/rooms/[roomId]/resume/page.test.tsx`

**Interfaces:**

- Consumes: `getOwnedRoom(roomId)`、`loadRecognitionProgress(roomId)`、`RecognitionResume`。
- Produces: `/rooms/[roomId]/resume`。

- [ ] **Step 1: 先寫各狀態的路由測試**

建立 `src/app/rooms/[roomId]/resume/page.test.tsx`：

```tsx
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class OwnedRoomAccessError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    getOwnedRoom: vi.fn(),
    loadRecognitionProgress: vi.fn(),
    notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
    redirect: vi.fn((path: string) => {
      throw new Error(`NEXT_REDIRECT:${path}`);
    }),
    OwnedRoomAccessError,
  };
});

vi.mock("@/features/rooms/server/owned-rooms", () => ({
  getOwnedRoom: mocks.getOwnedRoom,
  OwnedRoomAccessError: mocks.OwnedRoomAccessError,
}));
vi.mock("@/features/menu/server/recognition-progress", () => ({
  loadRecognitionProgress: mocks.loadRecognitionProgress,
}));
vi.mock("@/features/menu/ui/recognition-resume", () => ({
  RecognitionResume: () => <div>辨識恢復元件</div>,
}));
vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));

import ResumeRoomPage from "./page";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const room = {
  id: ROOM_ID,
  code: "ABC234",
  status: "recognizing",
  createdAt: "2026-07-24T01:00:00.000Z",
  lastActivityAt: "2026-07-24T03:00:00.000Z",
  expiresAt: "2027-07-25T03:00:00.000Z",
};

describe("ResumeRoomPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOwnedRoom.mockResolvedValue(room);
    mocks.loadRecognitionProgress.mockResolvedValue({
      roomId: ROOM_ID,
      roomStatus: "recognizing",
      pages: [],
      allTerminal: false,
      reviewReady: false,
    });
  });
  afterEach(cleanup);

  it.each(["draft", "recognizing"] as const)(
    "renders recovery progress for %s",
    async (status) => {
      mocks.getOwnedRoom.mockResolvedValue({ ...room, status });
      render(await ResumeRoomPage({
        params: Promise.resolve({ roomId: ROOM_ID }),
      }));
      expect(screen.getByRole("heading", { name: "恢復房間 ABC234" }))
        .toBeVisible();
      expect(mocks.loadRecognitionProgress).toHaveBeenCalledWith(ROOM_ID);
    },
  );

  it.each([
    ["reviewing", `/rooms/${ROOM_ID}/review`],
    ["open", `/rooms/${ROOM_ID}`],
    ["locked", `/rooms/${ROOM_ID}`],
  ] as const)("redirects %s to %s", async (status, target) => {
    mocks.getOwnedRoom.mockResolvedValue({ ...room, status });
    await expect(ResumeRoomPage({
      params: Promise.resolve({ roomId: ROOM_ID }),
    })).rejects.toThrow(`NEXT_REDIRECT:${target}`);
    expect(mocks.redirect).toHaveBeenCalledWith(target);
  });

  it.each([
    { status: "expired", expiresAt: room.expiresAt },
    { status: "recognizing", expiresAt: "2025-07-24T03:00:00.000Z" },
  ] as const)("renders expired for $status at $expiresAt", async (expiredRoom) => {
    mocks.getOwnedRoom.mockResolvedValue({ ...room, ...expiredRoom });
    render(await ResumeRoomPage({
      params: Promise.resolve({ roomId: ROOM_ID }),
    }));
    expect(screen.getByRole("heading", { name: "房間已過期" })).toBeVisible();
    expect(mocks.loadRecognitionProgress).not.toHaveBeenCalled();
  });

  it("uses not found for a missing or RLS-hidden room", async () => {
    mocks.getOwnedRoom.mockRejectedValue(
      new mocks.OwnedRoomAccessError("not_found"),
    );
    await expect(ResumeRoomPage({
      params: Promise.resolve({ roomId: ROOM_ID }),
    })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it("does not hide an infrastructure query failure", async () => {
    mocks.getOwnedRoom.mockRejectedValue(
      new mocks.OwnedRoomAccessError("query_failed"),
    );
    await expect(ResumeRoomPage({
      params: Promise.resolve({ roomId: ROOM_ID }),
    })).rejects.toMatchObject({ code: "query_failed" });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 執行頁面測試，確認 route 尚未存在**

Run:

```bash
npm test -- src/app/rooms/'[roomId]'/resume/page.test.tsx
```

Expected: FAIL，訊息包含無法解析 `./page`。

- [ ] **Step 3: 實作 server-side 狀態分派**

建立 `src/app/rooms/[roomId]/resume/page.tsx`：

```tsx
import { notFound, redirect } from "next/navigation";
import { loadRecognitionProgress } from "@/features/menu/server/recognition-progress";
import { RecognitionResume } from "@/features/menu/ui/recognition-resume";
import {
  getOwnedRoom,
  OwnedRoomAccessError,
} from "@/features/rooms/server/owned-rooms";

interface ResumeRoomPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function ResumeRoomPage({
  params,
}: ResumeRoomPageProps) {
  const { roomId } = await params;
  let room: Awaited<ReturnType<typeof getOwnedRoom>>;
  try {
    room = await getOwnedRoom(roomId);
  } catch (error) {
    if (
      error instanceof OwnedRoomAccessError &&
      error.code === "not_found"
    ) {
      notFound();
    }
    throw error;
  }

  const isExpired =
    room.status === "expired" || new Date(room.expiresAt).getTime() <= Date.now();
  if (isExpired) {
    return (
      <main className="page-shell">
        <p className="eyebrow">410 · 房間已到期</p>
        <h1>房間已過期</h1>
        <p>菜單、成員與點餐資料已進入清理流程，無法再開啟。</p>
      </main>
    );
  }

  if (room.status === "reviewing") redirect(`/rooms/${roomId}/review`);
  if (room.status === "open" || room.status === "locked") {
    redirect(`/rooms/${roomId}`);
  }

  const progress = await loadRecognitionProgress(roomId);
  return (
    <main className="page-shell">
      <p className="eyebrow">房間辨識進度</p>
      <h1>恢復房間 {room.code}</h1>
      <p>你可以安全離開此頁，稍後再從首頁回來查看。</p>
      <RecognitionResume initialProgress={progress} />
    </main>
  );
}
```

- [ ] **Step 4: 執行返回入口與相鄰頁面測試**

Run:

```bash
npm test -- src/app/rooms/'[roomId]'/resume/page.test.tsx src/app/rooms/'[roomId]'/review/page.test.tsx src/app/rooms/'[roomId]'/page.test.tsx
npm run typecheck
```

Expected: 全部 PASS；TypeScript 無錯誤。

- [ ] **Step 5: 提交返回入口**

```bash
git add src/app/rooms/'[roomId]'/resume/page.tsx src/app/rooms/'[roomId]'/resume/page.test.tsx
git commit -m "feat: route hosts back to current room state"
```

---

### Task 5: 真實工作階段驗收與完整品質門檻

**Files:**

- Create: `tests/e2e/owned-room-resume.spec.ts`

**Interfaces:**

- Consumes: `/api/rooms`、首頁「我的房間」、`/rooms/[roomId]/resume`。
- Produces: 同一匿名工作階段可見、另一匿名工作階段不可見的端到端證據。

- [ ] **Step 1: 寫端到端驗收**

建立 `tests/e2e/owned-room-resume.spec.ts`：

```typescript
import { expect, test } from "@playwright/test";

test("only the anonymous host can list and return to a created room", async ({
  browser,
  page: host,
}) => {
  await host.goto("/");
  const created = await host.evaluate(async () => {
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    return {
      status: response.status,
      body: await response.json() as { roomId?: string },
    };
  });
  expect(created.status).toBe(201);
  expect(created.body.roomId).toMatch(/^[0-9a-f-]{36}$/u);
  const roomId = created.body.roomId as string;

  await host.goto("/");
  const ownedRooms = host.getByRole("region", { name: "我的房間" });
  const resumeLink = ownedRooms.getByRole("link", { name: /回到房間/u });
  await expect(resumeLink).toHaveAttribute("href", `/rooms/${roomId}/resume`);

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await other.goto("/");
    await expect(
      other.getByRole("region", { name: "我的房間" })
        .getByRole("link", { name: /回到房間/u }),
    ).toHaveCount(0);
  } finally {
    await otherContext.close();
  }

  await resumeLink.click();
  await expect(host).toHaveURL(`/rooms/${roomId}/resume`);
  await expect(
    host.getByRole("heading", { name: /恢復房間/u }),
  ).toBeVisible();
  await expect(
    host.getByText("這個房間沒有可恢復的辨識工作。"),
  ).toBeVisible();
});
```

- [ ] **Step 2: 在本機 Supabase 與 app server 環境執行 E2E**

Run:

```bash
npm run test:e2e -- tests/e2e/owned-room-resume.spec.ts
```

Expected: 1 test PASS。若本機 Supabase 或 app server 未啟動，記錄明確的環境阻擋，不能把未執行宣稱為通過。

- [ ] **Step 3: 執行完整靜態與單元驗證**

Run:

```bash
npm test
npm run typecheck
npm run lint
npm run build
git diff --check
```

Expected: 所有命令 exit 0，沒有測試失敗、TypeScript error、ESLint error、build error 或 whitespace error。

- [ ] **Step 4: 檢查規格驗收對應**

逐項確認：

```text
[ ] 同一匿名瀏覽器在首頁看見自己建立的未到期房間
[ ] 另一匿名工作階段看不到該房間
[ ] draft/recognizing 顯示恢復進度
[ ] reviewing 導向校對
[ ] open/locked 導向點餐房
[ ] expired 顯示到期狀態
[ ] 首頁空列表與查詢失敗均保留建立／加入操作
[ ] UI 不呈現 host_user_id、token、storage path 或資料庫錯誤
```

- [ ] **Step 5: 提交端到端驗收**

```bash
git add tests/e2e/owned-room-resume.spec.ts
git commit -m "test: cover owned room resume flow"
```
