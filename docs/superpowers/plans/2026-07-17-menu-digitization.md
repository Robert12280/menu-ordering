# 菜單數位化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 從空專案交付一個可建立臨時房間、上傳多張菜單圖片、用 AI 轉為結構化資料、由發起人校對並發布的手機 Web 垂直切片。

**Architecture:** 使用 Next.js App Router 作為 Web UI 與 API，Supabase 提供匿名身分、PostgreSQL、Storage、Queues 與 Edge Function worker。共用辨識契約放在 `shared/menu`；Next.js 端透過 `VisionMenuExtractor` 呼叫 OpenAI Responses API，worker 只負責耐久取件、租約與重試。

**Tech Stack:** Node.js 24.12、npm 11、Next.js App Router、React、TypeScript、Supabase、OpenAI Responses API、Ajv、Vitest、Testing Library、Playwright、pgTAP。

## Global Constraints

- 使用 Node.js 24.12.0 與 npm 11.6.2；依賴版本由 `package-lock.json` 固定。
- 使用 TypeScript strict mode、App Router、ESLint；不加入微服務或第二套狀態管理框架。
- 每房最多八張圖片；接受 JPEG、PNG、WebP、HEIC，來源不超過 20 MB，正規化後長邊不超過 3000 像素且單張不超過 4 MB。
- 首版 AI 固定為 OpenAI Responses API 的 `gpt-5.6-terra`，使用 Structured Outputs 與 `store: false`。
- AI 產生的菜單必須經發起人校對及伺服器驗證後才可發布。
- MVP 幣別固定為 TWD，所有價格使用整數。
- 日常測試不得呼叫付費模型；OpenAI adapter 必須接受測試替身。
- 所有行為採 TDD：先看見指定失敗，再寫最小實作，再跑完整相關測試。

## Authoritative References

- [Next.js installation and supported runtime](https://nextjs.org/docs/app/getting-started/installation)
- [Supabase local development](https://supabase.com/docs/guides/local-development/cli/getting-started)
- [Supabase Queues](https://supabase.com/docs/guides/queues)
- [Supabase Edge Functions](https://supabase.com/docs/guides/functions)
- [OpenAI GPT-5.6 Terra capabilities](https://developers.openai.com/api/docs/models/gpt-5.6-terra)

---

## File Structure Map

```text
package.json                              專案腳本與依賴
package-lock.json                         固定依賴版本
tsconfig.json                             strict TypeScript 與 @/* alias
eslint.config.mjs                         Next.js ESLint 設定
vitest.config.ts                          jsdom 單元／元件測試
vitest.setup.ts                           jest-dom matcher
playwright.config.ts                      手機 E2E 設定
.env.example                              公開環境變數契約
src/app/layout.tsx                        全站 shell
src/app/page.tsx                          首頁入口
src/app/globals.css                       手機優先 design tokens
src/app/rooms/new/page.tsx                建房與上傳頁
src/app/rooms/[roomId]/review/page.tsx    發起人校對頁
src/lib/env/server.ts                     伺服器環境變數驗證
src/lib/supabase/browser.ts               瀏覽器 Supabase client
src/lib/supabase/server.ts                Server Supabase client
shared/menu/recognition-contract.ts       AI JSON Schema 與共享型別
src/features/rooms/domain/room.ts         RoomStatus 共用型別
src/features/menu/domain/menu-snapshot.ts 發布後菜單快照型別
src/features/menu/domain/menu-draft.ts    發布驗證與去重規則
src/features/menu/domain/image-policy.ts  圖片限制與正規化契約
src/features/menu/server/extractor.ts     VisionMenuExtractor 介面
src/features/menu/server/openai-extractor.ts OpenAI adapter
src/features/menu/server/jobs.ts          建立／執行辨識工作
src/features/menu/ui/menu-upload-form.tsx 上傳操作
src/features/menu/ui/menu-review-editor.tsx 校對操作
src/features/rooms/server/rooms.ts        建房、讀房、發布 use cases
src/app/api/rooms/route.ts                 建房 API
src/app/api/rooms/[roomId]/images/route.ts 簽名上傳與排入工作
src/app/api/rooms/[roomId]/menu/route.ts   儲存草稿 API
src/app/api/rooms/[roomId]/publish/route.ts 發布 API
src/app/api/internal/recognition-jobs/[jobId]/route.ts worker 內部入口
supabase/config.toml                       本機 Supabase 設定
supabase/migrations/202607170001_menu_digitization.sql 基礎 schema、RLS、RPC、bucket、queue
supabase/functions/recognize-menu-page/index.ts 耐久佇列 consumer
supabase/tests/menu_digitization.sql       pgTAP 權限與狀態測試
tests/e2e/menu-digitization.spec.ts        發起人完整旅程
tests/fixtures/menu-recognition.json       無付費模型的固定辨識結果
```

## Cross-Plan Contracts

後續兩份計畫不得改名或重定義下列介面：

- `RoomStatus` 位於 `src/features/rooms/domain/room.ts`。
- `MenuOption`、`MenuOptionGroup`、`MenuItem`、`MenuCategory`、`MenuSnapshot` 位於 `src/features/menu/domain/menu-snapshot.ts`。
- `RecognizedMenu` 位於 `shared/menu/recognition-contract.ts`。
- `VisionMenuExtractor` 位於 `src/features/menu/server/extractor.ts`。

```ts
export type RoomStatus =
  | "draft"
  | "recognizing"
  | "reviewing"
  | "open"
  | "locked"
  | "expired";

export interface VisionMenuExtractor {
  extract(input: {
    jobId: string;
    imageUrl: string;
    languageHints: readonly ["zh-Hant", "en"];
  }): Promise<RecognizedMenu>;
}

export interface MenuOption {
  id: string;
  name: string;
  priceDeltaTwd: number;
  position: number;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  position: number;
  options: MenuOption[];
}

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  basePriceTwd: number;
  position: number;
  optionGroups: MenuOptionGroup[];
}

export interface MenuCategory {
  id: string;
  name: string;
  position: number;
  items: MenuItem[];
}

export interface MenuSnapshot {
  roomId: string;
  version: number;
  status: RoomStatus;
  categories: MenuCategory[];
}
```

### Task 1: Bootstrap the Web Application and Quality Gates

**Files:**
- Create: `package.json`
- Create: `package-lock.json`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `eslint.config.mjs`
- Create: `vitest.config.ts`
- Create: `vitest.setup.ts`
- Create: `playwright.config.ts`
- Create: `.env.example`
- Create: `src/app/layout.tsx`
- Create: `src/app/page.tsx`
- Create: `src/app/globals.css`
- Test: `src/app/page.test.tsx`

**Interfaces:**
- Consumes: none.
- Produces: npm scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:watch`, `test:e2e`, `supabase`; `@/*` maps to `src/*`.

- [ ] **Step 1: Initialize npm and install the pinned toolchain**

Run:

```bash
npm init -y
npm install next@latest react@latest react-dom@latest @supabase/ssr@latest @supabase/supabase-js@latest ajv@latest heic2any@latest openai@latest qrcode@latest zod@latest
npm install --save-dev typescript@latest @types/node@latest @types/react@latest @types/react-dom@latest @types/qrcode@latest eslint@latest eslint-config-next@latest vitest@latest @vitejs/plugin-react@latest jsdom@latest @testing-library/react@latest @testing-library/jest-dom@latest @testing-library/user-event@latest @playwright/test@latest supabase@latest
npm pkg set private=true
npm pkg set scripts.dev="next dev"
npm pkg set scripts.build="next build"
npm pkg set scripts.lint="eslint ."
npm pkg set scripts.typecheck="tsc --noEmit"
npm pkg set scripts.test="vitest run"
npm pkg set scripts.test:watch="vitest"
npm pkg set scripts.test:e2e="playwright test"
npm pkg set scripts.supabase="supabase"
```

Expected: `package-lock.json` exists and every command exits 0. Network access may require approval.

- [ ] **Step 2: Add the TypeScript and test configuration**

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "es2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

Create `vitest.config.ts`:

```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "jsdom", setupFiles: ["./vitest.setup.ts"] },
});
```

Create `vitest.setup.ts`:

```ts
import "@testing-library/jest-dom/vitest";
```

Create `playwright.config.ts`:

```ts
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:3000", trace: "retain-on-failure" },
  webServer: { command: "npm run dev", url: "http://127.0.0.1:3000", reuseExistingServer: true },
  projects: [
    { name: "mobile-chrome", use: devices["Pixel 7"] },
    { name: "mobile-safari", use: devices["iPhone 14"] },
  ],
});
```

- [ ] **Step 3: Write the failing home-page test**

Create `src/app/page.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import HomePage from "./page";

it("offers menu upload as the primary action", () => {
  render(<HomePage />);
  expect(screen.getByRole("heading", { name: "一起點餐，不再漏單" })).toBeVisible();
  expect(screen.getByRole("link", { name: "拍攝或上傳菜單" })).toHaveAttribute("href", "/rooms/new");
});
```

- [ ] **Step 4: Run the focused test and confirm the red state**

Run: `npm test -- src/app/page.test.tsx`

Expected: FAIL because `src/app/page.tsx` does not exist.

- [ ] **Step 5: Add the minimal accessible application shell**

Create `src/app/page.tsx`:

```tsx
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="page-shell">
      <p className="eyebrow">臨時聚餐點餐房</p>
      <h1>一起點餐，不再漏單</h1>
      <p>拍下紙本菜單，校對後分享給同桌朋友。</p>
      <Link className="primary-action" href="/rooms/new">拍攝或上傳菜單</Link>
      <Link className="secondary-action" href="/join">輸入房間代碼</Link>
    </main>
  );
}
```

Create `src/app/layout.tsx` and `src/app/globals.css` with a single-column layout, 44px minimum touch targets, `color-scheme: light`, visible focus rings, and a 640px content maximum. Do not add component-library dependencies.

- [ ] **Step 6: Verify the foundation**

Run:

```bash
npm test -- src/app/page.test.tsx
npm run lint
npm run typecheck
npm run build
```

Expected: one passing test and all commands exit 0.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.json next.config.ts eslint.config.mjs vitest.config.ts vitest.setup.ts playwright.config.ts .env.example src/app
git commit -m "chore: bootstrap menu ordering web app"
```

### Task 2: Define Shared Recognition and Image Contracts

**Files:**
- Create: `shared/menu/recognition-contract.ts`
- Create: `src/features/rooms/domain/room.ts`
- Create: `src/features/menu/domain/menu-snapshot.ts`
- Create: `src/features/menu/domain/recognition-contract.test.ts`
- Create: `src/features/menu/domain/image-policy.ts`
- Test: `src/features/menu/domain/image-policy.test.ts`

**Interfaces:**
- Consumes: Ajv from Task 1.
- Produces: `RoomStatus`, `MenuSnapshot` and nested menu view types, `RecognizedMenu`, `menuRecognitionJsonSchema`, `assertRecognizedMenu(value)`, `ImagePolicyError`, `validateSourceImage(file)`.

- [ ] **Step 1: Write failing contract tests**

Create `src/features/menu/domain/recognition-contract.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { assertRecognizedMenu } from "../../../../shared/menu/recognition-contract";

describe("assertRecognizedMenu", () => {
  it("accepts categories, items, and priced option groups", () => {
    expect(() => assertRecognizedMenu({
      schemaVersion: 1,
      categories: [{
        name: "飲料",
        items: [{
          name: "紅茶",
          description: null,
          basePriceTwd: 40,
          optionGroups: [{
            name: "大小",
            minSelect: 1,
            maxSelect: 1,
            options: [{ name: "大杯", priceDeltaTwd: 10 }],
          }],
        }],
      }],
      warnings: [],
    })).not.toThrow();
  });

  it("rejects decimal TWD prices", () => {
    expect(() => assertRecognizedMenu({
      schemaVersion: 1,
      categories: [{ name: "主餐", items: [{ name: "麵", description: null, basePriceTwd: 70.5, optionGroups: [] }] }],
      warnings: [],
    })).toThrow(/basePriceTwd/);
  });
});
```

Create `src/features/menu/domain/image-policy.test.ts` with cases for supported MIME types, 20 MB source limit, and the eight-image room limit.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `npm test -- src/features/menu/domain`

Expected: FAIL because both domain modules are missing.

- [ ] **Step 3: Implement the recognition contract**

Create `shared/menu/recognition-contract.ts` with these exact public types:

```ts
import Ajv from "ajv";

export interface RecognizedOption {
  name: string;
  priceDeltaTwd: number;
}

export interface RecognizedOptionGroup {
  name: string;
  minSelect: number;
  maxSelect: number;
  options: RecognizedOption[];
}

export interface RecognizedItem {
  name: string;
  description: string | null;
  basePriceTwd: number;
  optionGroups: RecognizedOptionGroup[];
}

export interface RecognizedMenu {
  schemaVersion: 1;
  categories: Array<{ name: string; items: RecognizedItem[] }>;
  warnings: Array<{ code: "missing_price" | "possible_duplicate" | "unclear_relationship"; message: string }>;
}

export const menuRecognitionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "categories", "warnings"],
  properties: {
    schemaVersion: { const: 1 },
    categories: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "items"],
        properties: {
          name: { type: "string", minLength: 1 },
          items: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "description", "basePriceTwd", "optionGroups"],
              properties: {
                name: { type: "string", minLength: 1 },
                description: { type: ["string", "null"] },
                basePriceTwd: { type: "integer", minimum: 0 },
                optionGroups: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["name", "minSelect", "maxSelect", "options"],
                    properties: {
                      name: { type: "string", minLength: 1 },
                      minSelect: { type: "integer", minimum: 0 },
                      maxSelect: { type: "integer", minimum: 1 },
                      options: {
                        type: "array",
                        minItems: 1,
                        items: {
                          type: "object",
                          additionalProperties: false,
                          required: ["name", "priceDeltaTwd"],
                          properties: {
                            name: { type: "string", minLength: 1 },
                            priceDeltaTwd: { type: "integer", minimum: 0 },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    warnings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["code", "message"],
        properties: {
          code: { enum: ["missing_price", "possible_duplicate", "unclear_relationship"] },
          message: { type: "string", minLength: 1 },
        },
      },
    },
  },
} as const;

const validate = new Ajv({ allErrors: true }).compile(menuRecognitionJsonSchema);

export function assertRecognizedMenu(value: unknown): asserts value is RecognizedMenu {
  if (!validate(value)) throw new Error(`Invalid recognized menu: ${JSON.stringify(validate.errors)}`);
}
```

Create `image-policy.ts` with `SUPPORTED_IMAGE_TYPES`, `MAX_SOURCE_BYTES = 20_000_000`, `MAX_NORMALIZED_BYTES = 4_000_000`, `MAX_LONG_EDGE = 3000`, `MAX_IMAGES_PER_ROOM = 8`, and pure validation functions. Browser pixel conversion belongs to Task 4.

Create `room.ts` and `menu-snapshot.ts` from the exact Cross-Plan Contracts above. These files contain data types only and may not import React, Supabase, or server code.

- [ ] **Step 4: Verify contracts**

Run: `npm test -- src/features/menu/domain`

Expected: all recognition and image-policy tests pass.

- [ ] **Step 5: Commit**

```bash
git add shared/menu src/features/menu/domain
git commit -m "feat: define menu recognition contracts"
```

### Task 3: Add the Supabase Menu-Digitization Schema and Host RLS

**Files:**
- Create: `supabase/config.toml`
- Create: `supabase/migrations/202607170001_menu_digitization.sql`
- Create: `supabase/tests/menu_digitization.sql`
- Create: `src/types/database.ts`

**Interfaces:**
- Consumes: room states and TWD rules from the spec.
- Produces: tables `rooms`, `menu_images`, `recognition_jobs`, `categories`, `menu_items`, `option_groups`, `menu_options`; RPCs `create_room()`, `publish_room(uuid)`, `rotate_room_invite(uuid)`; private bucket `menu-images`; queue `menu-recognition`.

- [ ] **Step 1: Initialize local Supabase**

Run:

```bash
npm run supabase -- init
npm run supabase -- start
```

Expected: `supabase/config.toml` exists and local services are reported. Docker image downloads may require network approval.

Set `[auth] enable_anonymous_sign_ins = true` in `supabase/config.toml`.

- [ ] **Step 2: Write failing pgTAP tests**

Create `supabase/tests/menu_digitization.sql` to assert:

```sql
begin;
select plan(8);
select has_table('public', 'rooms', 'rooms exists');
select has_table('public', 'menu_items', 'menu_items exists');
select has_function('public', 'create_room', array[]::text[], 'create_room exists');
select has_function('public', 'publish_room', array['uuid'], 'publish_room exists');
select col_is_pk('public', 'rooms', 'id', 'rooms.id is primary key');
select col_has_check('public', 'menu_items', 'base_price_twd', 'prices are checked');
select policies_are('public', 'rooms', array['host_select_room', 'host_update_room'], 'rooms has host policies');
select policies_are('public', 'menu_items', array['host_manage_menu_items'], 'items have host policy');
select * from finish();
rollback;
```

- [ ] **Step 3: Run the database test and confirm the red state**

Run: `npm run supabase -- test db`

Expected: FAIL because the schema and functions do not exist.

- [ ] **Step 4: Implement the migration**

Create `202607170001_menu_digitization.sql` with:

- enum `room_status` containing the six approved values;
- UUID primary keys and `created_at`/`updated_at` timestamps;
- `rooms.host_user_id references auth.users(id)`, `version bigint default 1`, TWD currency check, invite-token hash, six-character room code, `last_activity_at`, `locked_at`, `expires_at`;
- image/job tables with one job per image and attempt count limited to three;
- category/item/option tables with room ownership, integer non-negative prices, deterministic `position`, and cascading foreign keys;
- `create_room()` as `security definer`, using `auth.uid()`, generating a unique room code and returning the room ID without an invite token;
- `publish_room(room_id uuid)` that verifies the host, requires at least one item, rejects empty names, invalid option bounds, unresolved recognition warnings, transitions `reviewing` to `open`, creates a 128-bit invite token, stores only its SHA-256 hash, and returns the raw token exactly once;
- `rotate_room_invite(room_id uuid)` that verifies the host and `open`, replaces the hash, increments room version, and returns one new raw token without changing existing memberships;
- host-only RLS policies based on `auth.uid() = rooms.host_user_id`;
- private Storage bucket `menu-images` and host-only object policies under path `<room-id>/<image-id>`;
- enabled `pgmq` extension and durable basic queue `menu-recognition`.

Do not expose the queue schema to browser roles.

- [ ] **Step 5: Reset the database and generate TypeScript types**

Run:

```bash
npm run supabase -- db reset
npm run supabase -- test db
npm run supabase -- gen types typescript --local > src/types/database.ts
```

Expected: migration applies, eight pgTAP assertions pass, and `Database` is exported.

- [ ] **Step 6: Commit**

```bash
git add supabase src/types/database.ts
git commit -m "feat: add menu digitization database schema"
```

### Task 4: Create Rooms and Upload Normalized Images

**Files:**
- Create: `src/lib/env/server.ts`
- Create: `src/lib/supabase/browser.ts`
- Create: `src/lib/supabase/server.ts`
- Create: `src/features/rooms/server/rooms.ts`
- Create: `src/features/menu/ui/menu-upload-form.tsx`
- Create: `src/app/rooms/new/page.tsx`
- Create: `src/app/api/rooms/route.ts`
- Create: `src/app/api/rooms/[roomId]/images/route.ts`
- Test: `src/features/menu/ui/menu-upload-form.test.tsx`
- Test: `src/features/rooms/server/rooms.test.ts`

**Interfaces:**
- Consumes: `create_room()`, image constants, generated `Database`.
- Produces: `createRoom(): Promise<CreatedRoom>`, `normalizeImage(file): Promise<NormalizedImage>`, `POST /api/rooms`, `POST /api/rooms/:id/images`.

- [ ] **Step 1: Write failing room and upload tests**

Test that `createRoom` calls anonymous sign-in when no session exists, then invokes `create_room`. Test the component rejects a ninth image and a 20,000,001-byte source before upload. Test uploaded thumbnails can be reordered and removed.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/features/rooms/server/rooms.test.ts src/features/menu/ui/menu-upload-form.test.tsx`

Expected: FAIL because the modules are absent.

- [ ] **Step 3: Implement environment and Supabase factories**

`server.ts` must use `createServerClient<Database>` and cookie callbacks from `next/headers`; `browser.ts` must memoize `createBrowserClient<Database>`. `server.ts` exports separate user-scoped and service-role clients so high-privilege code is explicit.

`.env.example` must contain names without values:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
OPENAI_API_KEY=
APP_INTERNAL_URL=http://127.0.0.1:3000
RECOGNITION_WORKER_SECRET=
```

- [ ] **Step 4: Implement image normalization and upload**

Use `heic2any` to convert HEIC/HEIF to a browser-decodable blob, then use a browser canvas pipeline that applies orientation through browser decoding, scales to `MAX_LONG_EDGE`, and exports WebP at decreasing quality until within `MAX_NORMALIZED_BYTES`. Corrupt or unsupported bytes return a typed `invalid_image` error; a valid HEIC source must pass the conversion tests. The API re-validates MIME, byte count, room ownership, and eight-image limit before returning a signed upload path and inserting `menu_images` plus `recognition_jobs` in one server-side operation.

Use this result contract:

```ts
export interface NormalizedImage {
  blob: Blob;
  width: number;
  height: number;
  mimeType: "image/webp";
}

export interface UploadedMenuImage {
  imageId: string;
  jobId: string;
  position: number;
  status: "queued";
}
```

- [ ] **Step 5: Verify upload behavior**

Run:

```bash
npm test -- src/features/rooms src/features/menu/ui/menu-upload-form.test.tsx
npm run typecheck
```

Expected: all focused tests pass and TypeScript exits 0.

- [ ] **Step 6: Commit**

```bash
git add .env.example src/lib src/features/rooms src/features/menu/ui src/app/rooms/new src/app/api/rooms
git commit -m "feat: create rooms and upload menu images"
```

### Task 5: Implement the OpenAI Vision Adapter

**Files:**
- Create: `src/features/menu/server/extractor.ts`
- Create: `src/features/menu/server/openai-extractor.ts`
- Test: `src/features/menu/server/openai-extractor.test.ts`
- Create: `tests/fixtures/menu-recognition.json`

**Interfaces:**
- Consumes: `RecognizedMenu`, `menuRecognitionJsonSchema`, `assertRecognizedMenu`.
- Produces: `VisionMenuExtractor`, `OpenAiVisionMenuExtractor`, `RecognitionProviderError`.

- [ ] **Step 1: Write the failing adapter tests**

Use an injected client with `responses.create`. Assert the request contains model `gpt-5.6-terra`, `store: false`, one `input_image`, language instructions for Traditional Chinese and English, and strict JSON Schema. Assert invalid output throws `RecognitionProviderError` with code `invalid_schema`.

- [ ] **Step 2: Run the focused test and confirm the red state**

Run: `npm test -- src/features/menu/server/openai-extractor.test.ts`

Expected: FAIL because the adapter is missing.

- [ ] **Step 3: Implement the adapter**

`extract()` must call `client.responses.create` with this shape:

```ts
const MENU_EXTRACTION_PROMPT = `
Read this restaurant menu image. Return Traditional Chinese and English text as printed.
Extract categories, items, integer TWD base prices, and structured option groups such as size,
spice level, and add-ons. Preserve option price deltas. Do not invent missing content.
Report missing prices, possible duplicates, and unclear option relationships in warnings.
`.trim();

const response = await this.client.responses.create({
  model: "gpt-5.6-terra",
  store: false,
  input: [{
    role: "user",
    content: [
      { type: "input_text", text: MENU_EXTRACTION_PROMPT },
      { type: "input_image", image_url: input.imageUrl, detail: "high" },
    ],
  }],
  text: {
    format: {
      type: "json_schema",
      name: "recognized_menu",
      strict: true,
      schema: menuRecognitionJsonSchema,
    },
  },
});
```

Parse `response.output_text`, validate it, and return it. One schema-repair call is allowed only when parsing or validation fails; the repair request receives the invalid text but not the image. Provider timeouts and 429/5xx responses are retryable; refusals and a second invalid schema are terminal.

Define provider errors exactly as:

```ts
export class RecognitionProviderError extends Error {
  constructor(
    readonly code: "timeout" | "rate_limited" | "provider_unavailable" | "refusal" | "invalid_schema",
    readonly retryable: boolean,
    message: string,
  ) {
    super(message);
  }
}
```

- [ ] **Step 4: Verify the adapter without network**

Run: `npm test -- src/features/menu/server/openai-extractor.test.ts`

Expected: request-shape, valid-output, one-repair, and terminal-error tests pass without an API key.

- [ ] **Step 5: Commit**

```bash
git add src/features/menu/server tests/fixtures/menu-recognition.json
git commit -m "feat: add structured menu vision adapter"
```

### Task 6: Process Recognition Jobs Durably

**Files:**
- Modify: `supabase/migrations/202607170001_menu_digitization.sql`
- Create: `src/features/menu/server/jobs.ts`
- Create: `src/app/api/internal/recognition-jobs/[jobId]/route.ts`
- Create: `supabase/functions/recognize-menu-page/index.ts`
- Test: `src/features/menu/server/jobs.test.ts`
- Test: `supabase/functions/recognize-menu-page/index.test.ts`

**Interfaces:**
- Consumes: queue `menu-recognition`, `VisionMenuExtractor`, `recognition_jobs`.
- Produces: `enqueueRecognition(jobId)`, `processRecognitionJob(jobId)`, Edge Function POST returning `{ processed, failed, skipped }` counts.

- [ ] **Step 1: Write failing job-state tests**

Cover `queued → processing → completed`, retryable failure returning to `queued` with incremented attempts, terminal third failure becoming `failed`, duplicate delivery of a completed job returning `skipped` without calling the extractor, categories with the same normalized name merging across pages, and exact duplicate items appearing only once while non-identical option structures remain separate for host review.

- [ ] **Step 2: Run the job tests and confirm the red state**

Run: `npm test -- src/features/menu/server/jobs.test.ts`

Expected: FAIL because `jobs.ts` is absent.

- [ ] **Step 3: Implement idempotent job processing**

Acquire a job by conditional update on `status in ('queued','processing')` and an expired lease. Set a five-minute lease and unique processing token. Fetch a five-minute signed image URL, call the extractor, save raw JSON and normalized draft rows transactionally, then mark complete. Only the holder of the processing token may finalize the job.

When all jobs in a room are terminal, call `mergeRecognizedPages(results)` in page order, merge equal normalized category names, collapse exact item/price/option duplicates, add `possible_duplicate` warnings for same-name non-identical items, save one draft, and transition the room from `recognizing` to `reviewing`. Failed pages remain visible for manual retry or manual entry.

- [ ] **Step 4: Implement the queue consumer**

The Edge Function must:

1. Verify `RECOGNITION_WORKER_SECRET` using constant-time comparison.
2. Read at most four queue messages with a 330-second visibility window.
3. POST each `jobId` to the protected Next.js internal route.
4. Delete a message after `completed`, `failed`, or `skipped`; leave it hidden until visibility expiry after transport failure.
5. Return counts without image data or model output in logs.

Add a Cron SQL invocation every minute as recovery. Creating a job must also invoke the Edge Function immediately after the enqueue transaction commits.

- [ ] **Step 5: Verify queue recovery and idempotency**

Run:

```bash
npm test -- src/features/menu/server/jobs.test.ts
npm run supabase -- functions serve recognize-menu-page --no-verify-jwt
npm run supabase -- test db
```

Expected: job tests and database tests pass; local function starts without import errors.

- [ ] **Step 6: Commit**

```bash
git add supabase src/features/menu/server/jobs.ts src/app/api/internal
git commit -m "feat: process menu recognition jobs durably"
```

### Task 7: Review, Validate, and Publish the Menu

**Files:**
- Create: `src/features/menu/domain/menu-draft.ts`
- Test: `src/features/menu/domain/menu-draft.test.ts`
- Create: `src/features/menu/ui/menu-review-editor.tsx`
- Test: `src/features/menu/ui/menu-review-editor.test.tsx`
- Create: `src/app/rooms/[roomId]/review/page.tsx`
- Create: `src/app/api/rooms/[roomId]/menu/route.ts`
- Create: `src/app/api/rooms/[roomId]/publish/route.ts`

**Interfaces:**
- Consumes: normalized database menu, room host RLS, `publish_room(uuid)`.
- Produces: `validateMenuDraft(draft): MenuIssue[]`, `saveMenuDraft`, `publishRoom`, `MenuSnapshot` version 1.

- [ ] **Step 1: Write failing domain and UI tests**

Domain cases: missing price, blank name, duplicate normalized item in one category, `minSelect > maxSelect`, required group with no options, and a valid menu. UI cases: image/menu tabs, unresolved issue count, disabled publish button, add/delete/reorder operations, and successful publish.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `npm test -- src/features/menu/domain/menu-draft.test.ts src/features/menu/ui/menu-review-editor.test.tsx`

Expected: FAIL because draft validation and editor are missing.

- [ ] **Step 3: Implement draft validation and atomic save**

Use stable client-generated UUIDs for categories/items/options so reordering does not recreate records. `saveMenuDraft` accepts the current room version and complete draft, validates it, then replaces the host-owned draft in one transaction and increments `rooms.version`. A stale version returns HTTP 409 with the latest snapshot. `publishRoom` returns the raw invite token, stores only its hash, and saves the raw token in host-scoped browser storage for QR rendering. If that browser value is lost, a host-only rotate action issues a replacement token and invalidates only unused invite links; existing room memberships remain valid.

Define issues exactly as:

```ts
export type MenuIssueCode =
  | "blank_name"
  | "missing_price"
  | "possible_duplicate"
  | "invalid_option_bounds"
  | "empty_required_group";

export interface MenuIssue {
  code: MenuIssueCode;
  path: string;
  message: string;
}
```

- [ ] **Step 4: Implement the mobile review editor**

Use two tabs rather than a split view. Keep issue count and save state sticky. Every control has a text label; drag handles also expose move-up/move-down buttons for keyboard and screen-reader use. Publish calls the server only after a successful save, renders the QR code from the returned raw token, and redirects to `/rooms/{roomId}`. Host status is derived from the authenticated room record, never from a query parameter.

- [ ] **Step 5: Verify review and publish**

Run:

```bash
npm test -- src/features/menu
npm run lint
npm run typecheck
```

Expected: all menu tests pass; lint and typecheck exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/features/menu src/app/rooms src/app/api/rooms
git commit -m "feat: review and publish recognized menus"
```

### Task 8: Prove the Host Tracer Flow End to End

**Files:**
- Create: `tests/e2e/menu-digitization.spec.ts`
- Create: `tests/e2e/fixtures/mock-recognition.ts`
- Modify: `package.json`
- Modify: `README.md`

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces: reproducible local host journey and documented verification commands.

- [ ] **Step 1: Write the failing Playwright journey**

The test must:

1. Open `/` and select upload.
2. Upload two fixture images.
3. Observe per-page queued and completed states from the fake extractor.
4. Open review, fix one missing price, add a required size option, and publish.
5. Assert the room is `open` and a QR/share link is visible.
6. Reload and confirm the published menu persists.

- [ ] **Step 2: Run the E2E test and confirm the red state**

Run: `npm run test:e2e -- tests/e2e/menu-digitization.spec.ts --project=mobile-chrome`

Expected: FAIL at the first missing integration behavior.

- [ ] **Step 3: Add deterministic test-mode wiring**

When `MENU_EXTRACTOR=fake`, construct a `FixtureVisionMenuExtractor` from `tests/fixtures/menu-recognition.json`. Reject this mode when `NODE_ENV=production`. Add `test:e2e:host` script that starts local Supabase, resets the database, runs the focused test, and stops services without deleting volumes.

- [ ] **Step 4: Document local setup**

`README.md` must list Node/npm requirements, `npm install`, `npm run supabase -- start`, copying `.env.example` to `.env.local`, `npm run dev`, focused unit tests, database tests, and the host E2E command. It must state that real OpenAI tests are opt-in and billed.

- [ ] **Step 5: Run the complete plan verification**

Run:

```bash
npm test
npm run supabase -- test db
npm run test:e2e -- tests/e2e/menu-digitization.spec.ts --project=mobile-chrome
npm run lint
npm run typecheck
npm run build
```

Expected: zero test failures and every command exits 0.

- [ ] **Step 6: Commit**

```bash
git add tests package.json package-lock.json README.md
git commit -m "test: cover host menu digitization journey"
```
