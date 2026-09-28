# Sprint: Local-to-shared Jazz transition

> **Status**: Approved
> **Slug**: local-to-shared-jazz-transition
> **Created**: 2026-09-28 12:03
> **Updated**: 2026-09-28 12:51
> **Source PRD**: none; follow-up from the accepted Shared Jazz domain foundation residual boundary
> **Source Spec**: `docs/spec.md`
> **Backlog Schema**: 2
> **Goal Mode**: incremental

Program-level sprint container. This Sprint closes the history-preserving
transition gap between a previously account-local Jazz room mapping and a
later externally authoritative shared room. It does not add LAN transport,
distributed first-write coordination, or legacy-message mutation rights.

## PRD

### Problem

- The accepted Shared Jazz foundation fails closed when an account already has an `account-owned-v1` or `legacy-public-v0` directory entry and room metadata later supplies a different authoritative shared `jazzRoomId`.
- That fail-closed behavior prevents silent history loss, but it also means an operator cannot move the same account/world into peer/cloud shared mode without abandoning the existing local history.
- A safe transition needs an explicit import protocol with durable provenance and resumability. The directory pointer must not switch until target history is durably synchronized.
- Content-based deduplication is unsafe because distinct chat messages may have identical text, sender, and timestamp. Resume identity must use source room + source message ID.
- `getOrCreateUnique()` remains a deterministic identity mechanism, not a distributed compare-and-set or cross-context transition coordinator.

### Users

- Existing Local First Jazz users whose world later gains an authoritative shared room.
- Operators enabling peer/cloud synchronization for a world that already has local Jazz history.
- Future shared-mode implementations that need deterministic, auditable migration semantics instead of silent remapping.

### Success Criteria

- When a different explicit shared room becomes authoritative for a world whose directory currently points to a local/legacy room, the runtime imports readable source history into the explicit target before changing the directory pointer.
- Imported messages retain user-visible kind, text/file name, sender identity, timestamp, and Jazz `authorAccountId` marker when present.
- Imported messages carry source-room/source-message provenance. Resume skips an already imported source message only when that provenance matches; a provenance collision with mismatched content fails closed.
- Images are re-materialized under the imported message owner rather than reusing an image CoValue whose ACL may remain private to the source room.
- A failed/interrupted import leaves the directory on the source room. Retrying the same source/target resumes without duplicating messages.
- The directory switches to an `explicit-existing-v1` entry only after all imported target messages and the target room are durably synchronized.
- The completed directory entry records the prior room and migration provenance needed for audit/recovery.
- An existing `explicit-existing-v1` mapping never silently remaps to a different explicit room.
- A concurrent same-runtime transition with different relevant inputs fails with typed `conflict`.

### Acceptance Scenarios

- Given an account-owned local room with text history and a different explicit shared room, resolution imports each source message once, persists the target, then resolves the explicit room and records the previous room ID.
- Given source image history, transition creates a new target-accessible image value and imports the image message with the same visible file/body metadata and provenance.
- Given a transition that fails after one or more target messages were imported but before directory cutover, retry reuses the same transition identity and does not duplicate already imported source messages.
- Given a target message already marked with the same source room/message provenance but different immutable visible metadata, transition returns typed `conflict` and leaves the source directory mapping unchanged.
- Given a second explicit target while a transition for the same world/source is in progress, transition returns typed `conflict`.
- Given an existing explicit shared mapping to room A and later explicit authority room B, resolution remains fail-closed; this Sprint does not silently migrate between shared authorities.

### Non-goals

- Cross-browser/cross-device first-write serialization or compare-and-set semantics.
- LAN peer discovery, LAN server orchestration, WebRTC, or transport selection.
- Mutating legacy messages that lack current Jazz authorship/owner authority.
- Message-ID preservation across rooms; imported target messages are new Jazz values with explicit source provenance.
- Semantic/content deduplication beyond exact migration provenance.
- Automatically merging two independently active shared-room histories.

## Architecture Notes

### Capabilities Touched

- Jazz room-directory schema and account-root migration.
- Local/legacy-to-explicit shared room transition journal/provenance.
- Jazz message schema migration provenance.
- Runtime room loading/import/cutover behavior.
- Focused lifecycle, image, conflict, retry, and authority-boundary tests.

### Dependency Order

1. Add additive transition/message provenance schemas while preserving the dynamic Jazz import boundary.
2. Add account-private per-world transition state and directory cutover provenance.
3. Implement source/target loading, exact provenance dedupe, image re-materialization, and target persistence.
4. Cut the directory pointer over only after target durability is confirmed.
5. Add retry/conflict/idempotency tests plus existing fail-closed regressions.
6. Run exact verification and semantic review before local integration.

### Risks

- Reusing private source image references would produce history that some target-room members cannot read; images must be copied under target-readable message ownership.
- Updating the existing directory entry field-by-field could expose partial remaps; cutover should point the directory record to a freshly materialized explicit entry.
- Resume markers that identify only by content could collapse legitimate duplicates; use source room/message IDs.
- Transition state itself is account-private coordination/provenance only and must not be described as cross-context consensus.
- A target room without write access must fail before directory cutover and leave source history authoritative.

## Backlog

Ordered execution queue; keep rows in dependency order. Mode `contract` runs
the full plan -> contract -> worktree flow; `inline` allows primary-tree
execution for small tasks. Every row needs a concrete acceptance line.

The `ID` cell is the persisted, immutable task identity (64 lowercase hex
characters). It is minted once when the row is created and must never be edited,
copied between rows, or regenerated: editing the Task text is a rename, not a new
task.

| # | ID | Status | Task | Mode | Acceptance | Plan |
|---|----|--------|------|------|------------|------|
| 1 | 3f5093ce8a97664c2ef41e4c894d4afd1aea89215c269f049d7c6484582edee4 | [x] | implement-resumable-local-to-shared-jazz-transition | contract | A different explicit shared room imports local/legacy text and image history exactly once with source provenance, retry after interruption creates no duplicates, target/provenance conflicts fail typed `conflict`, the directory switches only after durable target sync to `explicit-existing-v1` with previous-room provenance, and existing explicit-to-different authority remains fail-closed; focused Jazz lifecycle/schema tests plus lint and Play typecheck pass. | `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md` |

## Execution Log

Keep this section last; `repo-harness run sprint-backlog complete-task` appends rows here.

| When | Task | Plan | Result |
|------|------|------|--------|
| 2026-09-28 12:51 | implement-resumable-local-to-shared-jazz-transition | `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md` | done |
