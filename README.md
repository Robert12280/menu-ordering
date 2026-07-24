# 菜單點餐 MVP

這是一個以 Next.js、Supabase 與 OpenAI Vision 建置的菜單數位化原型。主辦人可以建立房間、上傳多頁菜單、檢查辨識結果、修正價格與選項，最後發布可由 QR code 或分享連結開啟的菜單快照。

## 開發基準

- Node.js 24（目前驗證版本：24.12.0）
- npm 11（目前驗證版本：11.6.2）
- Next.js 16、React 19、TypeScript 6 以下
- Supabase CLI 2.109、PostgreSQL 17
- Playwright 1.61（Chromium、WebKit）
- Docker Desktop 或 Docker Engine（Supabase 本機服務需要）

實際套件版本以 `package-lock.json` 為準。

## 安裝

```bash
npm ci
npx playwright install chromium webkit
```

## 本機環境變數

先啟動 Supabase，並查看本機連線資訊：

```bash
npm run supabase -- start
npm run supabase -- status --output env
```

複製 `.env.example` 為 `.env.local`，再將本機輸出對應到以下欄位：

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<本機 publishable 或 anon key>
SUPABASE_SECRET_KEY=<本機 secret 或 service-role key>
APP_INTERNAL_URL=http://127.0.0.1:3000
RECOGNITION_WORKER_SECRET=<自行產生且只供本機使用的隨機字串>
CLEANUP_CRON_SECRET=<自行產生且只供 cleanup cron / 手動修復使用的隨機字串>
RATE_LIMIT_HMAC_SECRET=<獨立產生的高熵隨機字串，不得與其他 secret 共用>
MENU_EXTRACTOR=fake
```

不要提交 `.env.local`、Edge Function 的環境檔、金鑰或 worker secret。

### OpenAI 真實辨識（選用）

平常開發與 E2E 可使用 `MENU_EXTRACTOR=fake`，不需要 OpenAI 金鑰，也不會呼叫 OpenAI。若要測試真實辨識，必須明確改為：

```dotenv
MENU_EXTRACTOR=openai
OPENAI_API_KEY=<你的 OpenAI API key>
```

這會真的呼叫 OpenAI API，並可能產生費用；請先確認帳務與用量限制。`fake` extractor 僅允許非 production 環境，production 使用它時會直接拒絕啟動辨識，避免誤把測試資料當成正式結果。

## 啟動開發環境

第一次啟動或需要乾淨資料庫時：

```bash
npm run supabase -- start
npm run supabase -- db reset
```

建立未納入版控的 `.env.edge.local`。Edge Function 位於 Docker 容器內，因此回呼主機上的 Next.js 要使用 `host.docker.internal`：

```dotenv
APP_INTERNAL_URL=http://host.docker.internal:3000
RECOGNITION_WORKER_SECRET=<必須與 .env.local 相同>
CLEANUP_CRON_SECRET=<必須與 .env.local 相同>
```

分別在兩個終端機啟動 Edge Function 與 Next.js：

```bash
npm run supabase -- functions serve --env-file .env.edge.local
```

```bash
npm run dev -- --hostname 0.0.0.0
```

接著開啟 `http://127.0.0.1:3000`。

## 保留與清理

- 房間資料會在鎖房後 24 小時，或 draft / recognizing / reviewing / open 房間最後活動後 24 小時到期。
- 到期房間最晚會在到期後 2 小時內由 `cleanup-expired-rooms` Edge Function 清除 PostgreSQL 與 `menu-images` bucket 內容。
- 如需營運手動補跑，可用與 Cron 相同的 `CLEANUP_CRON_SECRET` 呼叫 `POST /functions/v1/cleanup-expired-rooms`。
- 手動補跑範例：

```bash
curl -i \
  -X POST \
  http://127.0.0.1:54321/functions/v1/cleanup-expired-rooms \
  -H "content-type: application/json" \
  -H "x-cleanup-cron-secret: ${CLEANUP_CRON_SECRET}" \
  -d '{}'
```

- OpenAI 請求固定使用 `store: false`；本系統自己的房間資料與圖片遵守上述 24 小時清除。
- OpenAI 預設濫用監控內容仍可能保留最長 30 天；若部署帳戶已核准 Zero Data Retention，正式環境應啟用該控制。

## 測試與品質檢查

單元與整合測試：

```bash
npm test
npm run test:watch
```

資料庫 pgTAP 測試需要已啟動的本機 Supabase：

```bash
npm run supabase -- test db
```

靜態檢查與 production build：

```bash
npm run lint
npm run typecheck
npm run build
```

產生不呼叫 OpenAI 的 30 組確定性菜單 fixture：

```bash
npm run eval:menu:generate
```

付費菜單評估必須另外明確 opt in；CI 不會執行。20 人本機負載驗證可用：

```bash
SIMULATED_RTT_MS=100 SIMULATED_PACKET_LOSS=0.01 npm run test:load
```

負載報告寫入 `artifacts/load-room/report.json`；正式發布仍須以 staging
報告為準。完整的 Vercel／Supabase 檢查、smoke test、清理證據與 rollback
步驟見 [`docs/runbooks/deployment.md`](docs/runbooks/deployment.md)，十人手機
人工驗收見 [`docs/qa/usability-protocol.md`](docs/qa/usability-protocol.md)。

### 主辦人流程 E2E

建議使用可重入的完整本機 harness：

```bash
npm run test:e2e:host
```

它只接受 loopback Supabase URL，會啟動本機 Supabase、執行全新的 `db reset`、以 `fake` extractor 啟動 Edge Function、跑 mobile Chrome 測試，並在成功、失敗或收到中斷訊號時停止服務。資料庫 reset 會清除本機資料；最後的 stop 會保留 Docker volumes。此命令不會連線遠端 Supabase，也不會呼叫 OpenAI。

若所有服務與環境變數都已自行準備好，也可只跑 focused spec：

```bash
npm run test:e2e -- tests/e2e/menu-digitization.spec.ts --project=mobile-chrome
```

跨瀏覽器 production acceptance 會在相同 assertions 下跑 mobile Chrome
與 mobile Safari/WebKit：

```bash
npm run test:e2e:host -- tests/e2e/accessibility-and-retention.spec.ts
```

## 反向代理與 Origin 假設

修改資料的 API 會把瀏覽器 `Origin` 與公開的 `Host` 比對；應用程式可能監聽內部位址，但不能以內部 listener URL 當成公開 origin。若前方有反向代理，代理必須保留正確的公開 `Host`，並覆寫或移除用戶端送入的 forwarded headers。應用程式只接受單一且明確為 `http` 或 `https` 的 `x-forwarded-proto`，不信任 `x-forwarded-host`。正式環境仍應由受信任代理統一清理 headers，不能只靠應用層檢查取代完整的 CSRF 與代理安全設定。

## 發布快照與 C3 成員資格邊界

主辦人發布後，review 畫面重新載入的是已持久化的 published snapshot。參與者讀取該 snapshot 時，房間成員資格與邀請憑證仍由 C3 定義的 membership 邊界負責；本次主辦人 E2E 只驗證 host 的發布與 reload，不取代 C3 對參與者授權、加入房間及 snapshot 可見性的測試。
