> **Archived**: 2026-09-28 14:02
> **Related Plan**: plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
> **Outcome**: Completed
> **Lifecycle**: plan
> **Parent Run ID**: run-20260928-1402
> **Archive Projection V1**: `plans/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md` => `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/notes/20260928-1338-repair-real-jazz-text-and-resume-durability.notes.md` => `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1338-repair-real-jazz-text-and-resume-durability.contract.md` => `tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1338-repair-real-jazz-text-and-resume-durability.review.md` => `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`

# Plan: Sprint task: repair-real-jazz-text-and-resume-durability

> **Status**: Archived
> **Created**: 20260928-1338
> **Slug**: repair-real-jazz-text-and-resume-durability
> **Planning Source**: repo-harness-sprint
> **Orchestration Kind**: sprint-task
> **Source Ref**: sprint:plans/sprints/20260928-1337-jazz-migration-correctness-repair.sprint.md#repair-real-jazz-text-and-resume-durability
> **Artifact Level**: work-package
> **Promotion Reason**: worktree_boundary
> **Verification Boundary**: real Jazz text readback plus migration lifecycle fault injection, existing Jazz mutation/connection regressions, changed-file ESLint, and Play typecheck.
> **Rollback Surface**: revert the repair publication commit; prior migration behavior remains isolated in the preceding publication commit.
> **Spec**: `docs/spec.md`
> **Research**: installed `jazz-tools` `CoPlainText` declarations plus archived local-to-shared transition artifacts
> **Task Contract**: `tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Task Review**: `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Implementation Notes**: `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`

## Agentic Routing

- Selected route: isolated contract repair.
- P1 map: `JazzRuntime.normalizeMigratableMessage()` and `importedMessageMatches()` call primitive-only `toSafeString(item.text)`; `schema.ts` projection repeats the primitive-only logic.
- P2 trace: `persistTransitionDirectoryEntry()` mutates the directory record before awaiting its sync barrier; `finalizeResolvedExplicitTransition()` can later trust that in-memory mapping. `completeRoomTransition()` likewise returns immediately for in-memory `state === "completed"`.
- P3 decision: centralize loaded-Jazz-text extraction; make migration strict; reconfirm persistence on every resume path before reporting success.

## Approach

### Strategy

1. Add a shared text reader in `schema.ts` that accepts current primitive fixtures and loaded Jazz text values only when they expose a valid loaded CoValue shape plus supported `toString()`.
2. Use strict extraction in migration normalization and provenance comparison. Unsupported/unloaded text produces a typed failure rather than empty content.
3. Use the same reader in chat projection so real migrated messages display their actual text.
4. Add `confirmMigratedDirectoryPersistence()` and make already-cut-over resume re-sync the directory entry and directory record before journal completion.
5. Change transition completion so even an already-completed in-memory transition re-runs its sync barrier before success.
6. Add real Jazz value coverage and same-runtime failure/retry tests for both persistence barriers.

### File Changes

| File | Action | Description |
|---|---|---|
| `play/src/front/Chat/Connection/Jazz/schema.ts` | Edit | Shared Jazz text extraction and projection support for real `CoPlainText`. |
| `play/src/front/Chat/Connection/Jazz/JazzRuntime.ts` | Edit | Strict migration text extraction/comparison plus resume durability reconfirmation. |
| `play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts` | Edit | Real Jazz `CoPlainText` extraction/projection and migration-value proof. |
| `play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts` | Edit | Directory/journal persistence rejection + same-runtime retry and real-text conflict guards. |
| `play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts` | Edit if needed | Protect projection behavior with real-text-compatible helper semantics. |
| plan/contract/review/notes/sprint artifacts | Edit | Record exact repair scope/evidence. |

## Failure/Resume Rules

- A source message whose text is neither an accepted primitive fixture nor a loaded Jazz text value fails before target import/cutover.
- Matching migration provenance only skips when the extracted real text and other immutable metadata match.
- A directory cutover is not considered durable on resume until both the migrated directory entry and directory record successfully pass `waitForSync`.
- A transition marked completed in memory is not considered durable until its transition CoValue successfully passes `waitForSync`.
- Retrying in the same runtime after either injected sync failure must retry the failed barrier before returning success.

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---:|---:|---|
| Accepting arbitrary object `toString()` | Medium | High | Require loaded Jazz value shape: `$isLoaded === true`, `$jazz.id`, callable `toString`. |
| Projection regressions in string-based mocks | Medium | Medium | Preserve primitive strings/numbers/booleans/bigints in shared helper. |
| Resume causes duplicate import | Low | High | Existing provenance + transition lock remain unchanged; only durability barriers are repeated. |
| Extra sync wait affects latency | Low | Low | Only migration/resume path; correctness takes precedence. |

## Promotion Gate

- **Merge/PR unit**: one correctness repair for real Jazz text extraction/projection plus resume durability.
- **Rollback surface**: revert only the repair publication commit; prior accepted migration remains independently revertible.
- **Verification boundary**: exact contract checks for real Jazz text, fault-injected resume, regressions, lint, and Play typecheck.
- **Review/acceptance boundary**: one fresh exact-subject semantic review/typed receipt after verification.
- **High-risk surface**: persisted migration authority and collaborative text history.
- **Why not checklist row**: a history-loss P1 plus durability semantics require isolated implementation, exact verification, and semantic review.

## Evidence Contract

- **State/progress path**: this plan, its Sprint row, contract, notes, review, checks, and run snapshots.
- **Verification evidence**: the canonical Verification Plan in the task contract is the sole executable authority.
- **Evaluator rubric**: real text preserved exactly; unsupported text fails closed; provenance detects real-text mismatch; failed directory/journal barriers are retried before success.
- **Stop condition**: exact verification passes, acceptance receipt is valid, and transactional local integration completes.
- **Rollback surface**: revert the repair publication commit; no remote push in this Sprint.

## Task Breakdown

- [x] Implement loaded Jazz text extraction and strict migration use.
- [x] Fix chat projection to render real Jazz text.
- [x] Reconfirm directory and transition durability on resume.
- [x] Add real-Jazz and fault-injection regressions.
- [ ] Run exact verification, semantic review/acceptance, and local integration.
