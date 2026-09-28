> **Archived**: 2026-09-28 12:51
> **Related Plan**: plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
> **Outcome**: Completed
> **Lifecycle**: notes
> **Parent Run ID**: run-20260928-1251
> **Archive Projection V1**: `plans/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md` => `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/notes/20260928-1204-implement-resumable-local-to-shared-jazz-transition.notes.md` => `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1204-implement-resumable-local-to-shared-jazz-transition.contract.md` => `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1204-implement-resumable-local-to-shared-jazz-transition.review.md` => `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`

# Implementation Notes: implement-resumable-local-to-shared-jazz-transition

> **Status**: Active
> **Plan**: plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
> **Contract**: tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
> **Review**: tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
> **Last Updated**: 2026-09-28 12:33
> **Lifecycle**: notes

## Design Decisions

- Local/legacy-to-shared transition is explicit and history-first. A directory entry with `account-owned-v1` or `legacy-public-v0` may transition only when a different authoritative `explicitRoomId` is supplied. Existing `explicit-existing-v1 -> different explicit` remains typed `conflict`.
- The account root now has an account-private `roomTransitions` record. Each transition is a deterministic Jazz CoValue keyed by raw world key and records source room, target room, source permission model, state, and timestamps. This is provenance/resume state only; it is not claimed as cross-context compare-and-set.
- The source directory mapping remains authoritative until the target room import is durable. Target messages are pushed in source order and each imported message plus the target list are synchronized before advancing/cutover.
- Resume identity is exact source room ID + source message CoValue ID. Imported messages also record the source image CoValue ID when present so an image provenance marker cannot silently refer to a different source image.
- Existing target messages without migration provenance are left untouched. An exact provenance match with equivalent immutable visible metadata is re-synchronized and skipped; a marker collision with different kind/text/sender/author/timestamp/file/image-source identity fails typed `conflict`.
- Image history is not linked back to a source-private image CoValue. The source image is materialized to a Blob and a new image CoValue is created under the imported message owner, which inherits the target room owner group as reader.
- Directory cutover writes a fresh `explicit-existing-v1` directory entry carrying `previousRoomId`, `migrationTransitionId`, and `migratedAt`. If a concurrent/local state already points at the target, its transition provenance must match exactly or the runtime fails closed.
- If cutover succeeded but transition completion marking was interrupted, later resolution of the same explicit directory authority validates the directory/transition provenance and completes the journal.
- The dynamic Jazz bundle boundary remains unchanged: `JazzRuntime` keeps only erased schema types statically and loads `JazzSchemas` with the existing dynamic Jazz imports.

## Deviations From Plan Or Spec

- Added `migrationSourceImageId` beyond the initial plan wording. It is an additive provenance field that lets resume/conflict checks bind an imported image message to the exact source image CoValue instead of checking only that an image exists.
- The migration appends imported source history to the existing target list while preserving each source timestamp. This task does not attempt to reorder an already-active target room or merge two independently active histories chronologically.
- The Play typecheck verification command now runs `typesafe-i18n` first because generated i18n TypeScript files are intentionally ignored and absent in a fresh linked worktree.

## Tradeoffs Considered

| Option | Decision | Reason |
|--------|----------|--------|
| Mutate the old directory entry in place | Rejected | Multi-field mutation could expose partial authority change. |
| Switch directory before import | Rejected | Could strand local history after interruption. |
| Copy then repoint directory record | Selected | Source remains authoritative until the target is durable. |
| Content-based message dedupe | Rejected | Legitimate duplicate messages can have identical content. |
| Source room/message provenance | Selected | Stable retry identity without semantic guessing. |
| Reuse source image CoValue | Rejected | Target members may not have the source image ACL. |
| Re-materialize image under imported-message owner | Selected | Target room readers inherit read access through the message owner group. |
| Accept target room ID match alone after a race | Rejected | Could bless unrelated/manual remapping without the expected transition provenance. |
| Treat `getOrCreateUnique()` as a lock | Rejected | Earlier real two-context evidence disproved before-return value consensus. |

## Verification So Far

- Focused lifecycle + connection tests: 37/37 passed.
- Real Jazz identity/directory schema tests: 7/7 passed.
- Existing local mutation / chat-room mutation / unsupported-surface regressions: 13/13 passed.
- Combined task-boundary Jazz suite after semantic-review corrections: 59/59 passed (39 lifecycle/connection + 7 real schema + 13 mutation/unsupported).
- Changed-file ESLint: passed.
- Play TypeScript typecheck: passed after generating ignored typesafe-i18n outputs.
- `git diff --check`: passed.
- Strict Repo Harness workflow check: passed.
- Exact Repo Harness acceptance evidence has not yet been frozen; all numbers above are pre-freeze development checks.

## Open Questions / Explicit Boundaries

- Same-origin transition execution is serialized independently of Jazz value convergence: browser contexts use the Web Locks API under `wa:jazz:room-transition:v1:<worldKey>`, and non-browser/test contexts share an in-realm promise queue. The directory is re-read after lock acquisition, so a waiter observes a completed cutover instead of starting a second import. Cross-device/distributed coordination remains outside this Sprint; deterministic transition CoValue identity still does not guarantee concurrent initial value agreement.
- Legacy messages without the accepted `authorAccountId` + owner-role shape remain readable and importable but read-only.
- Shared-room A -> different shared-room B migration remains fail-closed and requires a separate authority/history merge contract.
- This Sprint does not chronologically merge an already-active target history with local history; imported source timestamps are preserved for presentation/audit.

## Evidence Links

- Checks: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`

## Promotion Filter

Promote a candidate to `tasks/lessons.md`, `docs/researches/`, or harness asset files only when all three hold: hard to reverse, surprising without local context, and a real trade-off existed. If any one is missing, keep it in this notes file instead.

## Promotion Candidates

- No lesson promotion yet; the generated-artifact worktree issue is environment-specific unless it repeats across tasks.
- Keep the distributed `getOrCreateUnique` limitation with the Shared Jazz architecture/contract evidence until a synchronization Sprint defines a cross-device coordinator.

## Semantic Review Corrections

- Codex reviewed candidate `759a7f8e98c3329120f8023434820352454513f5` / subject `sha256:435bc914f9afcd25f796937b4167d2fb98fea51e1e0baeff1717a13a104cdd1e`. The wrapper exposed an empty top-level findings array, but the raw transcript contained one P1 and one P2; the raw transcript is authoritative.
- P1: two runtimes could take independent target snapshots and append the same source message before either observed the other's migration provenance. Correction: the entire per-world transition is serialized under the browser Web Locks API for same-origin contexts, with a shared in-realm queue fallback for non-browser/test contexts. A waiter re-reads the directory inside the lock and, after another runtime has cut over, finalizes/returns the explicit authority without invoking import again. A two-runtime lifecycle regression pauses the first importer and proves the second importer is never called.
- P2: `writeOnly` was omitted from `assertRoomWritable`. Installed Jazz tests show `writeOnly` has both `canRead(testObject) === true` and `canWrite(testObject) === true` for ordinary CoValues. Correction: migration accepts `writeOnly`, with a focused regression, while `reader` remains denied.
- These corrections do not promote the Jazz transition CoValue itself to a lock or distributed CAS. Cross-device coordination remains deferred.
- Fresh exact verification and a new bound semantic review are required before acceptance.

## Final Review Budget / Acceptance Path

- A second Codex review was attempted for corrected candidate `0b005756d4d0c8a5f066349eeb99c55d997d9938` / subject `sha256:d71641a3c81c7abd8ec449dc8f2177271d56489a2ebfaa993c63cc295d035250`, but Repo Harness rejected it with `review_budget_exhausted`: this work package has already used its one semantic review and must close through owner acceptance after corrections.
- The consumed review's raw P1/P2 findings were both corrected before this candidate: same-origin concurrent import serialization/re-read and `writeOnly` migration authority.
- Fresh exact verification for the corrected subject passed 13/13 contract criteria and all five declared checks.
- The contract permits `user_waiver`. The user instructed this Sprint to be fixed and continued; any owner waiver is scoped to the corrected, exact-verified local candidate and local integration only. It does not authorize pushing the branch.
