# Ten-session mobile usability protocol

This is a moderated human release gate. It is a protocol, not evidence that the
sessions have been run.

## Goal and acceptance

Measure whether a first-time host can turn a three-image menu into a published
QR code without coaching through the product UI.

The gate passes only when at least 8 of 10 participants complete publication
within 60 seconds. Every session that does not publish within 60 seconds must
link to a concrete tracked issue before release. Missing records, substituted
participants, or facilitator intervention make the gate incomplete.

## Participants and setup

- Recruit ten distinct participants who have not used this build.
- Use a supported physical mobile device, split approximately evenly between
  current iOS Safari and Android Chrome.
- Give every participant the same three menu images, or an equivalent
  pre-approved set with the same expected draft.
- Verify before sessions that each three-image set produces a draft requiring
  no new item and no more than five field edits. If it does not, replace or
  correct the fixture before recruiting participants; do not coach around a
  broken fixture.
- Start each participant from the production-candidate home page with a clean
  anonymous browser profile. Screen recording requires explicit consent.

## Moderator script

Read only:

> 你要替這桌建立點餐房。請用這三張菜單圖片建立並檢查菜單，完成後發布 QR
> Code。請像平常使用手機一樣操作；如果卡住，可以說出你正在找什麼。

Do not point, name controls, correct edits, or explain the workflow. You may
repeat the task verbatim. Record any requested or accidental intervention and
mark the session as not independently completed.

## Timing and records

Start the timer when the participant selects the first image in the system
picker. Stop when the room invitation QR code becomes visible. Do not stop at
upload completion, recognition completion, or the publish-button press.

Record one row per participant:

| Session | Device/browser | Duration (s) | Field edits | Published? | QR visible? | Moderator intervention? | Observation notes | Issue link if failed |
|---|---|---:|---:|---|---|---|---|---|
| 01 | | | | | | | | |
| 02 | | | | | | | | |
| 03 | | | | | | | | |
| 04 | | | | | | | | |
| 05 | | | | | | | | |
| 06 | | | | | | | | |
| 07 | | | | | | | | |
| 08 | | | | | | | | |
| 09 | | | | | | | | |
| 10 | | | | | | | | |

Count a field edit whenever a participant changes a category, item, price,
description, option-group, or option value. Checking a required warning as
resolved is one edit. Image reordering and navigation are observations, not
field edits. Record publication outcome and QR visibility independently.

Observation notes should be factual: where focus or attention moved, the label
the participant expected, errors shown, backtracking, and spoken uncertainty.
Do not record menu content, invite tokens, room codes, signed URLs, or personal
identifiers.

## Decision

After all ten sessions:

1. Count sessions with an independently visible QR code in at most 60 seconds.
2. Verify every slower, abandoned, unpublished, or assisted session has a
   concrete issue link with reproduction evidence and severity.
3. Report the numerator as `N/10 within 60 seconds`, the median and p90
   duration, publication count, and edit-count range.
4. Pass only when `N >= 8`, all ten records are complete, and every failed
   session has an issue. Otherwise production remains blocked.

Attach the completed table and issue links to the release ticket; do not place
participant names or recordings in the repository.
