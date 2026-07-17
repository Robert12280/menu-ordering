# 營運、隱私與驗收 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 為完整多人點餐產品加入 24 小時資料清除、明確濫用限制、隱私與記錄防護、30 組菜單評估、20 人效能證據、跨瀏覽器驗收與可重現部署流程。

**Architecture:** 清理與限流狀態保存在 PostgreSQL，由 Supabase Cron 觸發短小、冪等的 Edge Functions。評估與負載工具放在 `scripts/`，預設不呼叫付費服務；CI 使用本機 Supabase 與假 AI adapter，正式 OpenAI 評估由明確的 opt-in 命令執行。

**Tech Stack:** 延續前兩份計畫；新增 Node.js `tsx` 腳本、Sharp 產生可重現視覺 fixtures、GitHub Actions，以及現有 Playwright/Vitest/pgTAP 驗收。

## Global Constraints

- 必須先完成 `2026-07-17-menu-digitization.md` 與 `2026-07-17-collaborative-ordering.md`。
- 已鎖定房間從 `locked_at` 起 24 小時到期；未完成房間從 `last_activity_at` 起 24 小時無活動即到期。
- 到期資料最晚在到期後兩小時內刪除；清理必須冪等且可安全重跑。
- 建房：每匿名使用者每小時五間、每來源 IP 每小時二十間。
- 短碼失敗：每來源 IP 每十分鐘十次、每裝置每十分鐘五次。
- 每張圖片最多三次自動辨識；單房最多八張不同圖片。
- OpenAI 請求固定 `store: false`；自身 Storage/PostgreSQL 遵守 24 小時清除。OpenAI 預設濫用監控可能保留最多 30 天，部署文件必須揭露。
- 20 人、RTT ≤ 100ms、封包遺失 < 1% 時，Broadcast 延遲 p95 ≤ 1.5 秒，已確認修改零遺失。
- 所有常態 CI 不得需要 OpenAI API key、Supabase 雲端專案或付費模型。

## Authoritative References

- [Supabase Cron](https://supabase.com/docs/guides/cron)
- [Supabase data deletion strategies](https://supabase.com/docs/guides/database/postgres/data-deletion)
- [OpenAI API data controls](https://platform.openai.com/docs/models/default-usage-policies-by-endpoint)
- [Playwright test runner](https://playwright.dev/docs/intro)

---

## File Structure Map

```text
supabase/migrations/202607170003_retention_and_limits.sql 到期、清理、限流 schema 與 Cron
supabase/functions/cleanup-expired-rooms/index.ts              Storage／資料清理 worker
supabase/tests/retention_and_limits.sql                        pgTAP 時間、冪等、限流測試
src/lib/security/rate-limit.ts                                 伺服器限流介面
src/lib/security/request-identity.ts                            IP／裝置雜湊鍵
src/lib/observability/safe-logger.ts                            欄位白名單記錄
src/lib/observability/safe-logger.test.ts                       機密資訊防洩漏測試
next.config.ts                                                  CSP 與安全 headers
src/app/privacy/page.tsx                                       清楚揭露資料生命週期
eval/menu/cases.ts                                             30 組確定性菜單定義
eval/menu/expected/*.json                                      人工可審查標註
scripts/generate-menu-eval-fixtures.ts                          SVG／PNG 生成器
scripts/run-menu-eval.ts                                        付費 opt-in 評估器
scripts/lib/menu-eval-metrics.ts                                正規化與指標
scripts/lib/menu-eval-metrics.test.ts                           指標測試
scripts/load-room.ts                                            20 人 Realtime 負載驗證
tests/e2e/accessibility-and-retention.spec.ts                   Safari／Chrome／到期 UX
.github/workflows/ci.yml                                       完整非付費 CI
docs/runbooks/deployment.md                                    部署與資料控制檢查表
docs/qa/usability-protocol.md                                  十場一分鐘建房測試流程
README.md                                                       開發、評估、負載命令
```

## Spec Coverage Matrix

| 規格範圍 | 實作任務 |
|---|---|
| 手機首頁、多圖上傳、格式／大小限制 | 菜單數位化 Tasks 1、2、4 |
| 多頁耐久 AI 辨識、合併、重試、`gpt-5.6-terra` | 菜單數位化 Tasks 5、6 |
| 強制校對、結構化選項、發布、QR Code | 菜單數位化 Tasks 2、7、8 |
| 匿名暱稱加入、20 人、邀請 token／短碼 | 多人協作 Tasks 1、2 |
| 完整房間快照、透明成員與訂單檢視 | 多人協作 Tasks 3、5 |
| 選項限制、TWD 計價、數量、合併、版本衝突 | 多人協作 Tasks 2、4 |
| Broadcast、Presence、斷線 outbox 與恢復 | 多人協作 Task 6 |
| 發布後修正、重算、取消與持久通知 | 多人協作 Task 7 |
| 發起人交易鎖單與雙視角彙整 | 多人協作 Task 8 |
| 24 小時到期、兩小時內實體清除 | 營運驗收 Task 1 |
| 建房、短碼與辨識濫用限制 | 營運驗收 Task 2 |
| RLS、私有圖片、機密記錄與資料保留揭露 | 菜單數位化 Task 3；多人協作 Task 2；營運驗收 Task 3 |
| 30 組 AI 評估與準確率門檻 | 營運驗收 Task 4 |
| 20 人、零遺失、p95 同步門檻 | 營運驗收 Task 5 |
| Safari／Chrome、無障礙、一分鐘可用性與部署門檻 | 營運驗收 Task 6 |

### Task 1: Expire and Delete Room Data Idempotently

**Files:**
- Create: `supabase/migrations/202607170003_retention_and_limits.sql`
- Create: `supabase/functions/cleanup-expired-rooms/index.ts`
- Create: `supabase/tests/retention_and_limits.sql`
- Regenerate: `src/types/database.ts`

**Interfaces:**
- Consumes: `rooms.locked_at`, `rooms.last_activity_at`, private `menu-images` bucket.
- Produces: `claim_expired_rooms(batch_size)`, `finalize_expired_room(room_id, claim_token)`, two-hour Cron job, cleanup result counts.

- [ ] **Step 1: Write failing retention tests**

Use a controllable SQL clock argument to assert:

- locked room expires exactly 24 hours after `locked_at`;
- draft/review/open room expires after 24 hours without activity;
- a room at 23:59:59 is not claimed;
- two workers cannot claim the same room simultaneously;
- finalization with a wrong claim token fails;
- finalization deletes room rows by cascade;
- repeating claim/finalize after deletion is a no-op, not an error.

- [ ] **Step 2: Run pgTAP and confirm the red state**

Run: `npm run supabase -- test db`

Expected: retention assertions fail because migration 003 is absent.

- [ ] **Step 3: Implement claims and finalization**

Add `retention_claim_token uuid`, `retention_claimed_at timestamptz`, and `expires_at` maintenance. `claim_expired_rooms` must use `for update skip locked`, set status `expired`, assign a fresh claim token, and return at most the requested batch with Storage prefixes. Claims older than 15 minutes are reclaimable.

`finalize_expired_room` deletes only when room ID and claim token match. Database cascades delete participants, menu, jobs, orders, notices, and mutations. Queue messages containing a deleted job ID are safe because processing returns `skipped`.

- [ ] **Step 4: Implement the cleanup Edge Function**

The function must:

1. Authenticate only the Cron secret.
2. Claim at most 50 rooms.
3. List and delete every object under each room prefix in pages of 100.
4. Finalize only after Storage reports no remaining objects.
5. Record counts `{ claimed, deleted, retried, failed }` without room content or filenames.
6. Return 200 even when individual rooms fail so successful rooms are not repeated unnecessarily.

Schedule it every two hours. Also expose a protected manual invocation for operational recovery.

- [ ] **Step 5: Verify cleanups**

Run:

```bash
npm run supabase -- db reset
npm run supabase -- test db
npm run supabase -- functions serve cleanup-expired-rooms --no-verify-jwt
npm run supabase -- gen types typescript --local > src/types/database.ts
```

Expected: retention pgTAP tests pass and function starts without import errors.

- [ ] **Step 6: Commit**

```bash
git add supabase src/types/database.ts
git commit -m "feat: delete expired room data"
```

### Task 2: Enforce Room, Join-Code, and Recognition Limits

**Files:**
- Modify: `supabase/migrations/202607170003_retention_and_limits.sql`
- Create: `src/lib/security/request-identity.ts`
- Test: `src/lib/security/request-identity.test.ts`
- Create: `src/lib/security/rate-limit.ts`
- Test: `src/lib/security/rate-limit.test.ts`
- Modify: `src/app/api/rooms/route.ts`
- Modify: `src/app/api/join/route.ts`
- Modify: `src/app/api/rooms/[roomId]/images/route.ts`

**Interfaces:**
- Consumes: request headers, signed device cookie, recognition attempts.
- Produces: `consumeRateLimit({ scope, key, limit, windowSeconds })`, HTTP 429 with `Retry-After`.

- [ ] **Step 1: Write failing security tests**

Test trusted proxy header selection, IPv4/IPv6 normalization, keyed HMAC instead of raw IP persistence, signed `order_device` cookie, fixed windows at boundaries, successful attempt not counted as short-code failure, and exact thresholds from Global Constraints.

- [ ] **Step 2: Run focused tests and confirm the red state**

Run: `npm test -- src/lib/security`

Expected: FAIL because security modules are absent.

- [ ] **Step 3: Implement privacy-preserving request keys**

```ts
export async function requestKey(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Buffer.from(signature).toString("hex");
}
```

Read the client IP only from the deployment platform's documented trusted header; local development uses the socket fallback. Store only HMAC keys and bucket timestamps. Rotate `RATE_LIMIT_HMAC_SECRET` only with an accepted temporary reset of counters.

- [ ] **Step 4: Implement atomic database limits**

Create `rate_limit_buckets(scope, key_hash, window_start, count)` with a composite primary key and an RPC that increments and returns remaining count atomically. Apply:

- `create:user`: 5 per 3600 seconds;
- `create:ip`: 20 per 3600 seconds;
- `join-failure:ip`: 10 per 600 seconds;
- `join-failure:device`: 5 per 600 seconds.

The image route enforces eight distinct images in the room and three attempts per image from database counts, not headers.

- [ ] **Step 5: Verify limit responses**

Run:

```bash
npm test -- src/lib/security
npm run supabase -- test db
npm run typecheck
```

Expected: exact-boundary, concurrency, and HTTP mapping tests pass.

- [ ] **Step 6: Commit**

```bash
git add supabase src/lib/security src/app/api
git commit -m "feat: enforce abuse limits"
```

### Task 3: Prevent Sensitive Logging and Publish the Privacy Contract

**Files:**
- Create: `src/lib/observability/safe-logger.ts`
- Test: `src/lib/observability/safe-logger.test.ts`
- Modify: `next.config.ts`
- Create: `src/app/privacy/page.tsx`
- Test: `src/app/privacy/page.test.tsx`
- Modify: `.env.example`

**Interfaces:**
- Consumes: server errors and request metadata.
- Produces: `safeLogger.info/error`, security headers, user-visible retention disclosure.

- [ ] **Step 1: Write failing log-redaction and privacy-page tests**

Pass objects containing raw invite tokens, signed image URLs, Authorization headers, OpenAI keys, image bytes, model output, nickname, and allowed IDs. Assert only event name, job/room IDs, status, duration, attempt, and sanitized error code remain. Assert the privacy page says local room data is removed after 24 hours and OpenAI abuse-monitoring content may remain up to 30 days unless Zero Data Retention is enabled.

- [ ] **Step 2: Run tests and confirm the red state**

Run: `npm test -- src/lib/observability src/app/privacy/page.test.tsx`

Expected: FAIL because logger and privacy page are absent.

- [ ] **Step 3: Implement a field-allowlist logger**

```ts
const allowed = new Set(["event", "roomId", "jobId", "status", "durationMs", "attempt", "errorCode"]);

function sanitize(fields: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => allowed.has(key)));
}

export const safeLogger = {
  info(event: string, fields: Record<string, unknown> = {}) {
    console.info(JSON.stringify({ event, ...sanitize(fields) }));
  },
  error(event: string, fields: Record<string, unknown> = {}) {
    console.error(JSON.stringify({ event, ...sanitize(fields) }));
  },
};
```

Replace direct logging in recognition, join, upload, correction, lock, and cleanup paths.

- [ ] **Step 4: Add security headers and disclosure**

Set CSP to self by default, allow images from self/blob/data and the configured Supabase host, allow connections only to self/Supabase/OpenAI from server-side code, deny framing, use `nosniff`, strict referrer policy, and a restrictive permissions policy. Do not expose OpenAI in browser CSP `connect-src`.

Add `RATE_LIMIT_HMAC_SECRET` and `CLEANUP_CRON_SECRET` to `.env.example`.

- [ ] **Step 5: Verify privacy controls**

Run:

```bash
npm test -- src/lib/observability src/app/privacy/page.test.tsx
npm run lint
npm run typecheck
npm run build
```

Expected: tests pass and production build emits no CSP/config error.

- [ ] **Step 6: Commit**

```bash
git add src/lib/observability src/app/privacy next.config.ts .env.example
git commit -m "feat: harden privacy and server logging"
```

### Task 4: Build a 30-Case Menu Recognition Evaluation

**Files:**
- Create: `eval/menu/cases.ts`
- Create: `eval/menu/expected/01.json` through `eval/menu/expected/30.json`
- Create: `scripts/generate-menu-eval-fixtures.ts`
- Create: `scripts/lib/menu-eval-metrics.ts`
- Test: `scripts/lib/menu-eval-metrics.test.ts`
- Create: `scripts/run-menu-eval.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `VisionMenuExtractor`, OpenAI key only under explicit opt-in.
- Produces: `eval/menu/generated/*.png`, `artifacts/menu-eval/report.json`, metrics `namePriceAccuracy`, `optionRelationAccuracy`, `manualRebuildRate`, `p90DurationMs`.

- [ ] **Step 1: Install fixture tooling and write failing metric tests**

Run: `npm install --save-dev sharp@latest tsx@latest`

Test Unicode NFKC, collapsed whitespace, currency/thousand separators, category-independent item matching, option group matching, p90 calculation, and a threshold failure report that identifies case IDs.

- [ ] **Step 2: Run metric tests and confirm the red state**

Run: `npm test -- scripts/lib/menu-eval-metrics.test.ts`

Expected: FAIL because metrics are absent.

- [ ] **Step 3: Implement deterministic metrics**

```ts
export function normalizeName(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export function normalizeTwd(value: string | number) {
  const digits = String(value).replace(/[NT$元,，\s]/gu, "");
  if (!/^\d+$/u.test(digits)) throw new Error(`Invalid TWD value: ${value}`);
  return Number(digits);
}

export function percentile90(values: number[]) {
  if (values.length === 0) throw new Error("At least one duration is required");
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.9) - 1];
}
```

- [ ] **Step 4: Define and generate exactly 30 cases**

`cases.ts` exports IDs `01`–`30`, each with menu text, expected JSON, layout, noise, rotation, reflection, and handwritten-note flags. Cover five vertical, five horizontal, five multi-column, five photographic/noisy backgrounds, five reflective/rotated images, and five handwritten or complex-option cases. Each case must contain at least three items; ten cases are Chinese-only, ten bilingual, and ten mixed English names with Chinese options.

The generator renders SVG at 1800×2400, composites deterministic seeded noise/reflection/rotation with Sharp, writes PNG, and copies its expected object to the matching JSON. Generated PNGs and reports are ignored by Git; case definitions and expected JSON are committed for human review.

- [ ] **Step 5: Implement the opt-in evaluator**

`npm run eval:menu` must refuse unless `RUN_PAID_EVAL=1` and `OPENAI_API_KEY` exist. Process at concurrency two, record per-case duration/errors, write a JSON report, and exit nonzero unless:

- name/price pair accuracy ≥ 0.90;
- at least 0.80 of menus require no new item and no more than five field edits;
- three-image groups use the slowest parallel page as group duration and have p90 ≤ 30,000 ms.

Always set `store: false`; never write images or raw model output to logs.

- [ ] **Step 6: Verify generation and metrics without paid calls**

Run:

```bash
npm test -- scripts/lib/menu-eval-metrics.test.ts
npm run eval:menu:generate
test "$(find eval/menu/generated -name '*.png' | wc -l)" -eq 30
```

Expected: metric tests pass and exactly 30 images are generated. Do not run the paid evaluator in normal verification.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json eval/menu/cases.ts eval/menu/expected scripts .gitignore
git commit -m "test: add menu recognition evaluation suite"
```

### Task 5: Verify 20-Person Realtime Performance and Zero Lost Writes

**Files:**
- Create: `scripts/load-room.ts`
- Create: `scripts/lib/load-report.ts`
- Test: `scripts/lib/load-report.test.ts`
- Modify: `package.json`
- Create: `artifacts/.gitkeep`

**Interfaces:**
- Consumes: local room APIs, private Realtime, one published fixture room.
- Produces: `artifacts/load-room/report.json` with confirmed/lost writes and latency percentiles.

- [ ] **Step 1: Write failing load-report tests**

Given fixed timestamps and mutation IDs, assert confirmed writes are matched exactly once, missing/duplicate writes fail, p50/p95/p99 are deterministic, and the acceptance predicate requires 20 clients, zero lost confirmed writes, and p95 ≤ 1500 ms.

- [ ] **Step 2: Run the test and confirm the red state**

Run: `npm test -- scripts/lib/load-report.test.ts`

Expected: FAIL because report logic is absent.

- [ ] **Step 3: Implement the load scenario**

Create one fixture room, authenticate 20 anonymous Supabase clients, join with `使用者01` through `使用者20`, subscribe all clients, then issue five sequential mutations per client with unique mutation IDs. Record server confirmation time and first observation time in every peer. After all writes, fetch a final snapshot to compare quantities and use a service-scoped test query against `order_mutations` to compare all confirmed mutation IDs; mutation IDs remain absent from the member snapshot.

Support `SIMULATED_RTT_MS=100` by delaying client send/receive handling and `SIMULATED_PACKET_LOSS=0.01` by dropping invalidation notifications; snapshot recovery must still produce zero lost confirmed writes. Use a fixed random seed.

- [ ] **Step 4: Add scripts and execute the local load check**

Add:

```json
{
  "scripts": {
    "test:load": "tsx scripts/load-room.ts",
    "eval:menu:generate": "tsx scripts/generate-menu-eval-fixtures.ts",
    "eval:menu": "tsx scripts/run-menu-eval.ts"
  }
}
```

Run:

```bash
npm test -- scripts/lib/load-report.test.ts
SIMULATED_RTT_MS=100 SIMULATED_PACKET_LOSS=0.01 npm run test:load
```

Expected: 20 clients, 100 confirmed mutations, zero lost mutations, and p95 ≤ 1500 ms in the report.

- [ ] **Step 5: Commit**

```bash
git add scripts package.json package-lock.json artifacts/.gitkeep .gitignore
git commit -m "test: verify realtime room capacity"
```

### Task 6: Add Cross-Browser Acceptance, CI, and Deployment Runbook

**Files:**
- Create: `tests/e2e/accessibility-and-retention.spec.ts`
- Create: `.github/workflows/ci.yml`
- Create: `docs/runbooks/deployment.md`
- Create: `docs/qa/usability-protocol.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: all product, database, evaluation, and load commands.
- Produces: repeatable CI and production-readiness checklist.

- [ ] **Step 1: Write the failing cross-browser acceptance test**

Test keyboard-only upload/review/order/lock flow, focus return from item customizer, 44px touch targets, accessible names, visible offline/locked messages, expired-room 410 page, privacy link, and absence of horizontal scrolling at 320px width. Run the same assertions in mobile Chrome and mobile Safari projects.

- [ ] **Step 2: Run both browsers and confirm the red state**

Run: `npm run test:e2e -- tests/e2e/accessibility-and-retention.spec.ts`

Expected: FAIL at any remaining accessibility or expired-room gap.

- [ ] **Step 3: Fix only the observed acceptance gaps**

Make the minimum UI or route changes required by the failing assertions. Do not introduce new product features. Rerun the focused test after each fix until both browser projects pass.

- [ ] **Step 4: Add non-paid CI**

The workflow must use Node 24, `npm ci`, cache npm, start local Supabase, run database tests, unit tests, lint, typecheck, build, install Playwright browsers, run both host and collaborative mobile-Chrome E2E journeys, generate exactly 30 evaluation fixtures, and upload Playwright traces only on failure. It must not define `OPENAI_API_KEY`.

- [ ] **Step 5: Write the deployment runbook**

Document exact checks for Supabase project creation, migrations, anonymous auth, private Storage, Queues, Realtime authorization, Cron secrets, Edge Function deployment, Next.js environment variables, OpenAI `store: false`, optional Zero Data Retention approval, rate-limit HMAC secret, smoke tests, rollback, manual cleanup invocation, and verifying a test room disappears no later than two hours after expiry.

State that production release is blocked until the paid 30-case evaluation meets thresholds and the 20-client load report passes against staging.

Create `docs/qa/usability-protocol.md` with ten moderated mobile sessions. Each participant receives a three-image menu whose expected draft needs no new item and no more than five field edits. Start timing at image selection and stop when the QR code is visible. Record duration, edit count, publication outcome, and observation notes. Acceptance requires at least eight of ten sessions to finish within 60 seconds; failed sessions must link a concrete issue before release.

- [ ] **Step 6: Run the final product verification**

Run:

```bash
npm ci
npm run supabase -- db reset
npm run supabase -- test db
npm test
npm run lint
npm run typecheck
npm run build
npm run test:e2e -- tests/e2e/menu-digitization.spec.ts --project=mobile-chrome
npm run test:e2e -- tests/e2e/collaborative-ordering.spec.ts --project=mobile-chrome
npm run test:e2e -- tests/e2e/accessibility-and-retention.spec.ts
npm run eval:menu:generate
SIMULATED_RTT_MS=100 SIMULATED_PACKET_LOSS=0.01 npm run test:load
```

Expected: every command exits 0; 30 fixtures generated; load report shows 20 clients, zero lost writes, p95 ≤ 1500 ms.

Run the ten-session usability protocol separately because it requires human participants. Production release remains blocked until its result is at least 8/10 within 60 seconds.

- [ ] **Step 7: Commit**

```bash
git add tests/e2e .github/workflows/ci.yml docs/runbooks/deployment.md docs/qa/usability-protocol.md README.md
git commit -m "chore: add production acceptance gates"
```
