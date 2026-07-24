# Production deployment runbook

This runbook deploys the application to Vercel and its data services to one
dedicated Supabase project. Complete every checkbox against staging before
promoting the same revision to production.

## Release gates

Production release is blocked until all three external gates have evidence
attached to the release:

1. The explicitly paid 30-case menu evaluation passes every documented
   threshold.
2. The 20-client load report passes against staging with 100 confirmed writes,
   zero lost confirmed writes, and broadcast p95 no greater than 1500 ms.
3. The ten-session human usability protocol in
   [`docs/qa/usability-protocol.md`](../qa/usability-protocol.md) passes.

Normal CI does not run a paid model, use a cloud Supabase project, or satisfy
these release gates.

## 1. Supabase project and database

- [ ] Create a dedicated Supabase project in the intended region and record its
  project reference in the deployment ticket.
- [ ] Link the checked-out release revision with
  `npx supabase link --project-ref <project-ref>`.
- [ ] Inspect pending migrations with `npx supabase db diff --linked`, then run
  `npx supabase db push --linked`.
- [ ] Confirm `npx supabase migration list --linked` shows every repository
  migration, including `202607170006_retention_and_limits.sql`, on both sides.
- [ ] In Authentication → Providers, enable anonymous sign-ins. Create a room
  in staging and verify `auth.users.is_anonymous` is true for its user.
- [ ] In Storage, confirm `menu-images` exists and is private. An unauthenticated
  object URL must return 400/401/403; a short-lived signed URL for the host must
  load.
- [ ] In Integrations → Queues, confirm the `menu-recognition` queue exists.
  Upload one image and verify a message is consumed and the job reaches
  `succeeded`.
- [ ] In Realtime Settings, keep private channels enabled. With two anonymous
  room members, verify `room:<room-id>` broadcasts and presence are received;
  a user outside the room must be unable to subscribe.

## 2. Cron, secrets, and Edge Functions

Generate independent high-entropy values; do not reuse Supabase, Vercel, or
OpenAI credentials:

```bash
openssl rand -hex 32 # RECOGNITION_WORKER_SECRET
openssl rand -hex 32 # CLEANUP_CRON_SECRET
openssl rand -hex 32 # RATE_LIMIT_HMAC_SECRET
```

- [ ] Store `RECOGNITION_WORKER_SECRET` and `CLEANUP_CRON_SECRET` as Supabase
  Edge Function secrets:

  ```bash
  npx supabase secrets set \
    RECOGNITION_WORKER_SECRET='<value>' \
    CLEANUP_CRON_SECRET='<value>' \
    APP_INTERNAL_URL='https://<vercel-production-host>'
  ```

- [ ] In the Supabase SQL editor, create the three Vault entries read by the
  repository Cron SQL. The two secret values must exactly match the Edge
  Function secrets above:

  ```sql
  select vault.create_secret(
    'https://<project-ref>.supabase.co',
    'project_url'
  );
  select vault.create_secret(
    '<RECOGNITION_WORKER_SECRET>',
    'recognition_worker_secret'
  );
  select vault.create_secret(
    '<CLEANUP_CRON_SECRET>',
    'cleanup_expired_rooms_cron_secret'
  );
  ```

- [ ] If using OpenAI extraction, also set `MENU_EXTRACTOR=openai` and
  `OPENAI_API_KEY` as Edge Function secrets. Never expose the key to Vercel
  browser variables.
- [ ] Deploy both functions from the release revision:

  ```bash
  npx supabase functions deploy recognize-menu-page --no-verify-jwt
  npx supabase functions deploy cleanup-expired-rooms --no-verify-jwt
  ```

- [ ] Verify the database Cron jobs exist and have the repository schedules:
  recognition dispatch every minute and expired-room cleanup every two hours.
- [ ] Verify each Cron request supplies its matching secret and reaches only the
  deployed function URL. A request with a wrong or absent secret must return
  401.
- [ ] Invoke each function once and inspect only allowlisted operational
  metadata; logs must contain no nickname, invite token, image URL, image
  bytes, or model output.

## 3. Vercel application

Create a Vercel project from the same repository and set the production and
preview values separately:

| Variable | Source / requirement |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable/anon key |
| `SUPABASE_SECRET_KEY` | Supabase secret/service-role key; server only |
| `APP_INTERNAL_URL` | Canonical Vercel deployment origin |
| `RECOGNITION_WORKER_SECRET` | Same value as the Edge Function |
| `RATE_LIMIT_HMAC_SECRET` | Independent 32-byte-or-longer random secret |
| `MENU_EXTRACTOR` | `openai` in production |

- [ ] Do not define `OPENAI_API_KEY` in any `NEXT_PUBLIC_*` variable.
- [ ] Deploy the exact release revision and record its Vercel deployment URL
  and commit SHA.
- [ ] Confirm production IP rate limiting uses Vercel's trusted
  `x-vercel-forwarded-for` header and raw addresses are represented only by
  HMAC digests in the database.
- [ ] Rotate `RATE_LIMIT_HMAC_SECRET` only during an approved window: rotation
  resets the effective fixed-window counters.

## 4. OpenAI data controls

- [ ] Capture a staging recognition request and verify the adapter sends
  `store: false`.
- [ ] Verify the configured model and project spending limit before enabling
  paid extraction.
- [ ] Record whether the OpenAI organization has separately received Zero Data
  Retention approval. ZDR is optional and must never be claimed merely because
  `store: false` is present.
- [ ] If ZDR is not approved, retain the product privacy disclosure that abuse
  monitoring content may remain for up to 30 days.

## 5. Smoke tests

- [ ] At 320 px width on mobile Chrome and mobile Safari/WebKit, create a room,
  upload three images, review the draft, publish, and see a QR code.
- [ ] Join from a second anonymous device by invite link and by short code.
- [ ] Place, edit, and remove an order; force offline mode, reconnect, and
  verify the outbox is recovered exactly once.
- [ ] Lock the room and verify every member sees a read-only state and the same
  final totals after reload.
- [ ] Open `/privacy` and verify the 24-hour lifecycle, two-hour cleanup window,
  `store: false`, and OpenAI retention caveat.
- [ ] Verify CSP, `X-Content-Type-Options`, frame denial, referrer policy, and
  permissions policy in the production response.

## 6. Cleanup proof and manual recovery

Create a disposable staging room, record only its ID and expiry time, and make
it eligible for cleanup. Invoke cleanup manually if waiting for the next
two-hour schedule is impractical:

```bash
curl --fail-with-body \
  --request POST \
  'https://<project-ref>.supabase.co/functions/v1/cleanup-expired-rooms' \
  --header 'content-type: application/json' \
  --header "x-cleanup-cron-secret: ${CLEANUP_CRON_SECRET}" \
  --data '{}'
```

- [ ] Confirm the response reports the room claimed and deleted without
  exposing filenames.
- [ ] Confirm the room row and all dependent rows are absent.
- [ ] Confirm listing the private Storage prefix for that room returns no
  objects.
- [ ] Confirm room access returns the expired/not-found state.
- [ ] Record proof that the test room disappeared no later than two hours after
  its `expires_at` timestamp. A later deletion blocks release.

## 7. Rollback

1. Stop promotion and preserve the failing deployment URL, commit SHA, and
   sanitized logs.
2. In Vercel, promote the last known-good deployment. Do not roll back the
   database by deleting migration history.
3. If a migration is responsible, ship a new forward-only corrective migration
   and validate it on staging before production.
4. Redeploy the last known-good Edge Function bundle if a function regressed.
5. Re-run room creation, publish/join, order/lock, privacy, and cleanup smoke
   tests.
6. Keep cleanup enabled unless the incident specifically proves it unsafe; if
   paused, run the protected manual cleanup after remediation and verify the
   two-hour retention objective.
