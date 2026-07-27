# Two-cohort mobile usability protocol

This is a moderated human release gate. It is a protocol, not evidence that the
sessions have been run.

## Goal and acceptance

Measure whether two independent cohorts of first-time users can complete the
core journeys without coaching through the product UI:

1. Ten host-cohort participants each turn a three-image menu into a published
   QR code.
2. Ten different participant-cohort participants each join a prebuilt room and
   add one menu item to their order.

The host denominator is exactly the ten host-cohort records. The participant
denominator is exactly the ten participant-cohort records; never combine the
cohorts or replace a failed record. The gate passes only when at least 8/10
hosts complete publication within 60 seconds and at least 8/10 participants
independently join and add an item. Every failed journey must link to a
concrete tracked issue before release. Missing records, substituted
participants, or facilitator intervention make the gate incomplete.

## Participants and setup

- Recruit 20 distinct participants who have not used this build: ten for the
  host cohort and ten different people for the participant cohort.
- Within each cohort, use supported physical mobile devices split approximately
  evenly between current iOS Safari and Android Chrome.
- Before every journey, start a fresh anonymous browser profile with no cookies,
  local/session storage, cache, service worker, or owned-room history for this
  origin. Do not reuse a profile between participants or between setup and a
  participant session.

### Host-cohort setup

- Start each host from the production-candidate home page.
- Give every host the same three menu images, or an equivalent
  pre-approved set with the same expected draft.
- Verify before sessions that each three-image set produces a draft requiring
  no new item and no more than five field edits. If it does not, replace or
  correct the fixture before recruiting participants; do not coach around a
  broken fixture.
- The host journey starts with no existing room, invite, uploaded image, draft,
  or order data in that browser profile.

### Participant-cohort setup

- A facilitator who is not the participant must prebuild one unique room per
  session from a separate browser profile.
- Publish the approved participant fixture before the session: one visible
  category, at least three available items, one item with a required option,
  room status `open`, only the host joined, and no existing order lines.
- Keep the prebuilder host connected so room presence and synchronization use
  the production-candidate path. Record the build identifier and fixture
  revision, but never place the live room code or invite token in this
  repository.
- Prepare both the six-character room code and invite link. Assign five
  participant sessions to code entry and five to invite-link entry in advance,
  and record the assigned entry method; do not switch methods after a session
  starts.
- For a code session, open the production-candidate join page and show only the
  assigned code. For a link session, start by opening the assigned invite link.
  In both cases the participant chooses their own in-room nickname.
- Never reuse a room after a participant has joined or ordered. Archive it and
  create a fresh room with the same initial fixture for the next record. If
  room setup is not open, empty, and synchronized before timing starts, discard
  the setup attempt and recreate it before admitting a participant.

Screen recording requires explicit consent in either cohort.

## Moderator script

For the host journey, read only:

> 你要替這桌建立點餐房。請用這三張菜單圖片建立並檢查菜單，完成後發布 QR
> Code。請像平常使用手機一樣操作；如果卡住，可以說出你正在找什麼。

For the participant journey, read only:

> 請加入這個點餐房，並把一份你想吃的餐點加入自己的點餐。請像平常使用手機一樣操作；
> 如果卡住，可以說出你正在找什麼。

Do not point, name controls, correct edits, or explain the workflow. You may
repeat the task verbatim. Record any requested or accidental intervention and
mark the session as not independently completed.

## Timing and records

For the host journey, start the timer when the host selects the first image in
the system picker. Stop when the room invitation QR code becomes visible. Do
not stop at upload completion, recognition completion, or the publish-button
press.

For the participant journey, start the timer when the assigned join page or
invite link is visible. Stop only when the added item is visible under
`我的餐點` and no pending synchronization indicator remains.

Record one row per host-cohort participant:

| Host session | Device/browser | Duration (s) | Field edits | Published? | QR visible? | Moderator intervention? | Observation notes | Issue link if failed |
|---|---|---:|---:|---|---|---|---|---|
| H01 | | | | | | | | |
| H02 | | | | | | | | |
| H03 | | | | | | | | |
| H04 | | | | | | | | |
| H05 | | | | | | | | |
| H06 | | | | | | | | |
| H07 | | | | | | | | |
| H08 | | | | | | | | |
| H09 | | | | | | | | |
| H10 | | | | | | | | |

Record one row per participant-cohort participant:

| Participant session | Entry method | Device/browser | Duration (s) | Joined? | Item visible in 我的餐點? | Sync settled? | Moderator intervention? | Observation notes | Issue link if failed |
|---|---|---|---:|---|---|---|---|---|---|
| P01 | | | | | | | | | |
| P02 | | | | | | | | | |
| P03 | | | | | | | | | |
| P04 | | | | | | | | | |
| P05 | | | | | | | | | |
| P06 | | | | | | | | | |
| P07 | | | | | | | | | |
| P08 | | | | | | | | | |
| P09 | | | | | | | | | |
| P10 | | | | | | | | | |

Count a field edit whenever a participant changes a category, item, price,
description, option-group, or option value. Checking a required warning as
resolved is one edit. Image reordering and navigation are observations, not
field edits. Record publication outcome and QR visibility independently.

Observation notes should be factual: where focus or attention moved, the label
the participant expected, errors shown, backtracking, and spoken uncertainty.
Do not record menu content, invite tokens, room codes, signed URLs, or personal
identifiers.

## Cross-device and assistive-technology checks

Complete these checks on the production-candidate build and link each failure
to a tracked issue:

- At 375px width, mobile landscape, and 200% text zoom, no critical content is
  clipped or hidden behind sticky actions.
- In both light and dark themes, text, borders, keyboard focus, disabled
  controls, and error states remain distinguishable.
- VoiceOver and TalkBack announce room status, selected tabs, errors, and sync
  outcomes.
- Offline actions clearly say they are queued; after reconnecting, the UI
  confirms whether synchronization succeeded or failed.

## Decision

After all 20 sessions:

1. From H01–H10 only, count hosts with an independently visible QR code in at
   most 60 seconds.
2. From P01–P10 only, count participants who independently joined, added one
   menu item, saw it under `我的餐點`, and reached a settled sync state.
3. Verify every slower, abandoned, unpublished, unable-to-join, unable-to-add,
   or assisted journey has a concrete issue link with reproduction evidence
   and severity.
4. Report `N/10 hosts published within 60 seconds` and
   `N/10 participants joined and added`,
   together with median and p90 host duration, publication count, and
   edit-count range.
5. Pass only when both numerators are at least 8, all 20 records are complete,
   every failed journey has an issue, and the cross-device and
   assistive-technology checks have no unresolved release-blocking failure.
   Otherwise production remains blocked.

Attach the completed table and issue links to the release ticket; do not place
participant names or recordings in the repository.
