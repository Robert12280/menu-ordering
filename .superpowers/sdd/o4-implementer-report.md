# O4 Implementer Report

## Status
- complete

## Commit
- `7ccfa2e83689d54227ee64033522dcce1549f76d` — `test: add menu recognition evaluation suite`

## Files
- `eval/menu/cases.ts`
- `eval/menu/expected/01.json` … `eval/menu/expected/30.json`
- `scripts/generate-menu-eval-fixtures.ts`
- `scripts/lib/menu-eval-metrics.ts`
- `scripts/lib/menu-eval-metrics.test.ts`
- `scripts/run-menu-eval.ts`
- `package.json`
- `package-lock.json`
- `.gitignore`

## RED
- Command: `npm test -- scripts/lib/menu-eval-metrics.test.ts`
- Result: failed as expected before implementation
- Failure: `Failed to resolve import "./menu-eval-metrics"` from `scripts/lib/menu-eval-metrics.test.ts`

## Install
- Reused already-completed install in this worktree per parent handoff:
  `npm install --save-dev sharp@latest tsx@latest`
- Reported result from handoff: `added 7 / removed 2 / changed 3`
- `npm audit` reported `1 moderate / 3 high`; no `audit fix` run because out of O4 scope

## Commands / Results
- `npm test -- scripts/lib/menu-eval-metrics.test.ts`
  - PASS after implementation: `12 passed`
- `npm run eval:menu:generate`
  - PASS
  - Needed escalated execution because sandbox blocked `tsx` IPC pipe creation
  - Output: `Generated 30 menu fixtures (10 lines in case 01, sample sha256 3c85139bb2da)`
- `test "$(find eval/menu/generated -name '*.png' | wc -l)" -eq 30`
  - PASS
- `npm run eval:menu`
  - PASS as expected refusal without opt-in/key
  - Exit code: nonzero
  - stderr: `Refusing paid menu eval without RUN_PAID_EVAL=1 and OPENAI_API_KEY.`
  - `artifacts/menu-eval/report.json` written with:
    - `status: "refused"`
    - refusal reason only
    - no case payloads
- `npm test`
  - PASS: `59 passed`, `459 passed`
- `npm run lint`
  - PASS
- `npm run typecheck`
  - PASS
- `git diff --check 7c83bcbf64920b6ebe08a5e09c2fe25b991eb65b..HEAD`
  - PASS

## Hash Evidence
- First pass hashes captured to `/tmp/menu-eval-hash-pass1.txt`
- Second pass hashes captured to `/tmp/menu-eval-hash-pass2.txt`
- Comparison command:
  - `diff -u /tmp/menu-eval-hash-pass1.txt /tmp/menu-eval-hash-pass2.txt`
  - Result: no output, exit 0
- Deterministic sample hashes:
  - `eval/menu/generated/01.png` → `3c85139bb2da3911ba5bd21adaa7051000abcb94d30803b4652edc9c66a5889f`
  - `eval/menu/expected/01.json` → `4967540c4b991365277cceede96b18a2012a6d08621639b428c24b5b3a52c1da`

## Self-Review
- Verified 30 committed expected JSON files exist and are individually reviewable.
- Verified generated PNGs are written under `eval/menu/generated/` and are gitignored.
- Verified refusal path writes a sanitized report before any provider construction.
- Verified evaluator uses existing `OpenAiVisionMenuExtractor` contract and preserves `gpt-5.6-terra` / structured outputs / `store: false`.
- Verified no `.codegraph/`, generated PNGs, or `artifacts/menu-eval/report.json` were committed.

## Concerns
- `tsx` execution required escalated permission in this environment because sandboxed IPC pipe creation failed; repository code itself passed once run outside that sandbox restriction.
- Worktree still has untracked `.codegraph/`; intentionally left uncommitted per brief.

## Reviewer Fixes (2026-07-23)

### RED
- `npm test -- scripts/lib/menu-eval-metrics.test.ts`
  - Failed on manual rebuild semantics:
    - extra predicted items were not counted as deletion edits
- `npm test -- scripts/run-menu-eval.test.ts`
  - Failed because:
    - `createRefusalReport` was absent
    - `runMenuEval` was absent
    - static import / module side effect shape prevented guard-first testing

### GREEN
- Moved provider loading behind the opt-in/key guard via dynamic `await import(...)`.
- Exported injectable evaluator entrypoints for testing:
  - `createRefusalReport`
  - `runMenuEval`
- Added per-case isolation and sanitized fixed error codes for:
  - expected JSON read failure
  - fixture PNG read failure
  - provider load failure
  - provider extraction failure
  - metrics failure
  - report write failure
- Manual rebuild now charges at least one edit for each unmatched predicted item deletion and still reports `extraItemCount`.

### Additional Commands / Results
- `npm test -- scripts/lib/menu-eval-metrics.test.ts`
  - PASS: `14 passed`
- `npm test -- scripts/run-menu-eval.test.ts`
  - PASS: `4 passed`
- `npm run eval:menu`
  - PASS as expected refusal without opt-in/key after reviewer fixes
  - stderr remained sanitized: `Refusing paid menu eval without RUN_PAID_EVAL=1 and OPENAI_API_KEY.`
- `npm run eval:menu:generate`
  - PASS
  - Inputs to generator were unchanged by reviewer fixes, so prior two-pass hash evidence remains applicable
- `test "$(find eval/menu/generated -name '*.png' | wc -l)" -eq 30`
  - PASS
- `npm test`
  - PASS: `60 passed`, `465 passed`
- `npm run lint`
  - PASS
- `npm run typecheck`
  - PASS
- `git diff --check 7c83bcbf64920b6ebe08a5e09c2fe25b991eb65b..HEAD`
  - PASS

### Fix Commit
- `cec7f444421c617f7fbdc586618885307fb5c490` — `test: harden menu eval reviewer fixes`
