# C8 Implementer Report

## Outcome

C8 now atomically locks an open room, returns the final persisted snapshot from the lock transaction, makes the ordering surface read-only, and renders matching by-item and by-participant final summaries. The collaborative mobile-Chrome E2E proves the four-context workflow, price correction, lock/write serialization, offline outbox discard, reload persistence, and database total.

## RED / GREEN Evidence

- The original feature-missing RED was run before this final-completion handoff, but no raw output or prior C8 report was available to cite. The handoff stated the focused C8 unit tests were already 25/25 GREEN. I did not recreate an artificial missing-module RED.
- Harness RED: `npm test -- scripts/e2e-host-harness.test.mjs` ran 13 tests with 1 expected failure because `resolvePlaywrightArgs` did not exist. GREEN: the same command passed 13/13 after adding explicit Playwright argument pass-through while preserving the menu-digitization default.
- Debug-only E2E RED: direct Playwright execution without Supabase environment values reached POST `/api/rooms` and returned 500. This was expected missing-environment behavior, not a product failure; production room creation was not changed.
- Harness E2E RED 1 reached the locked late-write path, but a broad `/儲存失敗/` locator matched two alerts. The assertion was narrowed to the item-customizer alert.
- Harness E2E RED 2 reached the participant summary, but unscoped `NT$150` matched both a total and line subtotal. Assertions now bind each participant heading to its own total row.
- E2E GREEN: `npm run test:e2e:host -- tests/e2e/collaborative-ordering.spec.ts --project=mobile-chrome` passed 1/1 in 34.4 seconds, including final database state `{ count: 3, total: 290 }` and the expected three persisted participants.

## Final Verification

- Focused C8: 3 files, 12 tests passed.
- Full Vitest: 52 files, 392 tests passed.
- pgTAP: 6 files, 324 tests passed. The first attempt after E2E cleanup correctly reported no local database; after starting local Supabase, the required command passed, and the stack was stopped afterward.
- Collaborative Playwright mobile Chrome: 1/1 passed through the local host harness.
- `npm run lint`: exit 0.
- `npm run typecheck`: exit 0.
- `npm run build`: exit 0; the summary route was included in the production route manifest.
- `git diff --check`: exit 0 before report creation and rerun before commit.

## Files Changed

- `scripts/e2e-host-harness.mjs`, `scripts/e2e-host-harness.test.mjs`: accept tested pass-through Playwright arguments while retaining the existing default.
- `supabase/migrations/202607170005_collaborative_ordering.sql`, `supabase/tests/collaborative_ordering.sql`: set the locked expiry, return the final snapshot, and verify atomic lock output.
- `src/features/rooms/server/snapshot.ts`: expose validated snapshot-document parsing for the lock result.
- `src/features/orders/server/lock-room.ts`, `src/features/orders/server/lock-room.test.ts`: authenticated lock use case and sanitized error mapping.
- `src/features/orders/ui/order-tabs.tsx`, `src/features/orders/ui/order-tabs.test.tsx`, `src/app/rooms/[roomId]/page.tsx`: host confirmation and summary redirect.
- `src/features/orders/ui/order-summary.tsx`, `src/features/orders/ui/order-summary.test.tsx`, `src/app/rooms/[roomId]/summary/page.tsx`, `src/app/rooms/[roomId]/summary/page.test.tsx`: final projections and locked-room page.
- `src/app/globals.css`: lock dialog and summary presentation.
- `tests/e2e/collaborative-ordering.spec.ts`: four-context collaborative proof and final SQL assertion.

## Self-Review

- No production fallback masks absent Supabase configuration. The harness is the only place that derives and injects local test environment values.
- Host authorization and open/version checks remain database-enforced; the client confirmation is UX, not the security boundary.
- The returned summary source is the final lock-transaction snapshot. Both projections are checked against one grand total.
- E2E selectors are scoped to semantic roles and participant rows where duplicate display values are valid.
- No credentials or local secrets are included in this report.

## Concerns

- No blocking concerns. The intentional rejected late write appears as a Next development-server error log during E2E, while the browser and database assertions confirm the expected locked result.
- The initial C8 feature RED count cannot be independently reported because this worker inherited the implementation without its raw RED log.
