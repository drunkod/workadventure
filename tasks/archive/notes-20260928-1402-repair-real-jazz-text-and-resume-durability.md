> **Archived**: 2026-09-28 14:02
> **Related Plan**: plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
> **Outcome**: Completed
> **Lifecycle**: notes
> **Parent Run ID**: run-20260928-1402
> **Archive Projection V1**: `plans/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md` => `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/notes/20260928-1338-repair-real-jazz-text-and-resume-durability.notes.md` => `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1338-repair-real-jazz-text-and-resume-durability.contract.md` => `tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1338-repair-real-jazz-text-and-resume-durability.review.md` => `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`

# Implementation Notes: repair-real-jazz-text-and-resume-durability

> **Status**: Active
> **Plan**: plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
> **Contract**: tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md
> **Review**: tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md
> **Last Updated**: 2026-09-28 13:51
> **Lifecycle**: notes

## Confirmed Root Causes

- Installed `jazz-tools` declares `CoPlainText extends String` with supported `toString()`, `valueOf()`, and `toJSON()`, but a real value is an object at runtime.
- Pre-fix real-SDK regression: `CoPlainText.toString()` returned `history must survive` while `JazzRuntime.normalizeMigratableMessage()` returned `""`. The focused test failed 1/8 exactly at that assertion.
- `mapJazzMessageToChatMessage()` repeated the same primitive-only conversion and therefore had the same real-value projection hole.
- Directory cutover mutates `roomDirectory[worldKey]` before awaiting record sync. A failed wait can therefore leave an in-memory explicit mapping that the next resolve sees.
- Transition completion mutates `state = completed` before awaiting transition sync. A failed wait can therefore leave an in-memory completed journal.

## Design Decisions

- `readJazzTextValue()` is the single text boundary for migration/projection. It keeps primitive fixture compatibility but accepts collaborative objects only when they are loaded Jazz values with a Jazz id and string-valued `valueOf()/toString()`.
- Arbitrary objects with incidental `toString()` are rejected. Extraction exceptions become `undefined`; strict migration converts that into typed `JazzWorldRoomError` rather than empty text.
- Migration normalization uses strict extraction with `unavailable`; target provenance comparison uses strict extraction with `conflict`.
- Real chat projection uses the same helper, so loaded `CoPlainText` displays its actual content.
- Migrated explicit authority is re-confirmed by syncing the directory entry, syncing the directory record, and validating exact entry id/room/provenance readback.
- `finalizeResolvedExplicitTransition()` performs that directory barrier before transition completion. A migrated directory entry whose transition journal is unavailable now fails closed.
- `completeRoomTransition()` always confirms transition persistence, even when its current in-memory state already says `completed`.
- Existing transition locks, source-room/message dedupe, image provenance, shared authority rules, and legacy mutation rules are unchanged.

## Regression Evidence

- Real Jazz regression creates a real account, real `CoPlainText`, real message schema, and real source/target room values.
- It imports the same source room twice and asserts exactly one target message, exact text `history must survive`, exact migration provenance, and correct chat projection.
- A real target message with matching migration provenance but different `CoPlainText` content is rejected by the comparison.
- Fault injection for directory durability makes `roomDirectory.$jazz.waitForSync()` reject after `set()` mutated memory; the same runtime retry must call the barrier again before success.
- Fault injection for transition durability makes the transition `waitForSync()` reject after `state = completed` mutated memory; the same runtime retry must call the transition barrier again before success.
- Unsupported object text fails typed `unavailable` instead of importing an empty string.

## Verification So Far

- Focused deterministic repair suites passed: runtime lifecycle + chat-room mutation.
- Real Jazz runtime-readback suite passed with 8/8 tests, including real `CoPlainText` source/target room import twice with exactly one migrated message.
- Regression suite: 20/20 passed (connection lifecycle, runtime mutation, unsupported surface).
- Changed-file ESLint: passed.
- `git diff --check`: passed.
- Full Play typecheck was started after `typesafe-i18n` generation; final exact verification will re-run the canonical command.

## Boundaries

- Cross-device/distributed transition coordination remains out of scope.
- Shared-room A → B migration remains fail-closed.
- Legacy messages without accepted Jazz authorship/owner authority remain read-only.
- No remote push is authorized by this Sprint.

## Evidence Links

- Checks: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`
