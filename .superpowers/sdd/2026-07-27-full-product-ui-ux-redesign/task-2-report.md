# Task 2 Report — Home and room entry flows

## Scope

- Reworked the home hero and recent owned-room entry section.
- Kept each owned room's continuation link at `/rooms/${room.id}/resume`.
- Applied shared page shells, fields, buttons, notices, and empty states to home, join, privacy, and resume entry pages.
- Normalized only the visible short room code; invite tokens remain request-body-only and are not rendered or stored.

## TDD evidence

### RED

Updated the home, owned-room, and join-form behaviour tests first, then ran:

```text
npm test -- src/app/page.test.tsx src/features/rooms/ui/owned-room-list.test.tsx src/features/participants/ui/join-room-form.test.tsx
```

Expected failures observed: missing `建立點餐房` / `加入朋友的房間` actions, missing `最近的點餐房` region, un-normalized short code in the submit body, and missing field-associated generic `room_unavailable` recovery text.

### GREEN

After the minimal UI and normalization changes:

```text
npm test -- src/app/page.test.tsx src/features/rooms/ui/owned-room-list.test.tsx src/features/participants/ui/join-room-form.test.tsx
3 files passed, 14 tests passed

npm test -- src/app/page.test.tsx src/app/privacy/page.test.tsx src/app/rooms/[roomId]/resume/page.test.tsx src/features/rooms/ui/owned-room-list.test.tsx src/features/participants/ui/join-room-form.test.tsx
5 files passed, 29 tests passed

npm run typecheck
passed
```

## Self-review

- `room_unavailable` is intentionally generic: it does not distinguish an absent room from an expired room.
- Invite-token rendering/persistence protections remain covered by the existing focused test.
- `npm run lint` is blocked by a pre-existing unrelated error in `src/ui/bottom-sheet.tsx:5` (`@typescript-eslint/no-empty-object-type`).
