> **Archived**: 2026-09-28 12:51
> **Related Plan**: plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
> **Outcome**: Completed
> **Lifecycle**: plan
> **Parent Run ID**: run-20260928-1251
> **Archive Projection V1**: `plans/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md` => `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/notes/20260928-1204-implement-resumable-local-to-shared-jazz-transition.notes.md` => `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1204-implement-resumable-local-to-shared-jazz-transition.contract.md` => `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1204-implement-resumable-local-to-shared-jazz-transition.review.md` => `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`

# Plan: Sprint task: implement-resumable-local-to-shared-jazz-transition

> **Status**: Archived
> **Created**: 20260928-1204
> **Slug**: implement-resumable-local-to-shared-jazz-transition
> **Planning Source**: repo-harness-sprint
> **Orchestration Kind**: sprint-task
> **Source Ref**: sprint:plans/sprints/20260928-1203-local-to-shared-jazz-transition.sprint.md#implement-resumable-local-to-shared-jazz-transition
> **Artifact Level**: work-package
> **Promotion Reason**: worktree_boundary
> **Verification Boundary**: focused Jazz schema/runtime lifecycle and regression tests, changed-file ESLint, Play TypeScript typecheck, then Repo Harness exact verification/acceptance.
> **Rollback Surface**: revert the single publication commit for this task; source-room history and the pre-cutover directory entry remain the rollback authority until durable target cutover.
> **Spec**: `docs/spec.md`
> **Research**: accepted Shared Jazz domain artifacts under `plans/archive/` and `tasks/archive/`
> **Task Contract**: `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Task Review**: `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Implementation Notes**: `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`

## Agentic Routing

- Selected route: contract-level implementation in an isolated worktree.
- Routing reason: migration semantics affect persisted Jazz schemas, history durability, resumability, and shared-room authority.
- Due diligence:
  - P1 map: `JazzRuntime.resolveWorldRoomInternal()` currently throws when a local/legacy directory room differs from an explicit authoritative room; `persistDirectoryEntry()` cannot replace a mapped world.
  - P2 trace: `GameManager` supplies resolved metadata `jazzRoomId`; `JazzChatConnection` requires `explicit-existing-v1` in peer/cloud; therefore the runtime must perform the history-preserving transition before returning.
  - P3 decision rationale: use an account-private transition journal plus source-message provenance markers; never infer dedupe from content and never treat Jazz unique identity as cross-context compare-and-set.

## Workflow Inventory

- Active plan: `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md`
- Sprint contract: `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Sprint review: `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Implementation notes: `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Deferred-goal ledger: `tasks/todos.md`
- Current checks: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`
- Scope authority: contract `allowed_paths`
- Execution isolation: create/bind a linked contract worktree before product edits.

## Approach

### Strategy

1. Extend the account-private Jazz root with a per-world transition record and extend directory/message schemas additively with migration provenance.
2. When an existing directory entry conflicts with an explicit room:
   - permit automatic transition only from `account-owned-v1` or `legacy-public-v0`;
   - keep `explicit-existing-v1 -> different explicit` fail-closed;
   - load both source and target and require target write authority before import.
3. Create or reopen one account-private transition CoValue keyed by raw world key. Its source/target pair is immutable for the transition; mismatches are typed `conflict`.
4. Import source messages in source order. Each imported target message records `migrationSourceRoomId` and `migrationSourceMessageId`.
   - Existing target messages without those markers are untouched.
   - Exact marker match with equivalent immutable metadata is treated as already imported.
   - Marker match with different immutable metadata is typed `conflict`.
   - Images are re-materialized under the imported message owner so target readers do not depend on source-room image ACLs.
5. Confirm imported message/target durability before cutover.
6. Materialize a fresh explicit directory entry with previous-room + transition provenance, then switch the account directory record to it and confirm directory persistence.
7. Mark the transition completed. If cutover succeeded but completion marking was interrupted, later resolution of the same explicit room may finalize the matching journal.
8. Serialize same-origin transition execution with a browser Web Lock keyed by raw world key (plus a shared in-realm queue for non-browser/test contexts), re-read directory authority after lock acquisition, and do not claim cross-device/distributed serialization.

### Trade-offs

| Option | Pros | Cons | Decision |
|---|---|---|---|
| Mutate existing directory entry in place | Minimal new values | Multi-field partial state can expose a half-remap | Reject |
| Switch pointer first, import later | Fast cutover | Can strand history or expose partial target | Reject |
| Copy history then atomically-ish repoint directory record | Source remains authoritative until target durable | Temporary duplicate storage during transition | Use |
| Content-based dedupe | No new message fields | Collapses legitimate duplicate messages | Reject |
| Source room/message provenance dedupe | Deterministic resume identity | Adds additive message metadata | Use |
| Reuse source image CoValue | Cheap | Target members may lack source image ACL | Reject |
| Re-materialize image under target-readable message owner | Preserves readable history | Extra storage and image copy work | Use |

## Detailed Design

### File Changes

| File | Action | Description |
|---|---|---|
| `play/src/front/Chat/Connection/Jazz/JazzSchemas.ts` | Edit | Add transition record/root migration and directory cutover provenance fields. |
| `play/src/front/Chat/Connection/Jazz/schema.ts` | Edit | Add optional source-room/source-message migration markers to message schema/types. |
| `play/src/front/Chat/Connection/Jazz/JazzRuntime.ts` | Edit | Implement transition journal, source/target loading, provenance dedupe, image copy, durability barrier, and directory cutover. |
| `play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts` | Edit | Prove account migration/root transition storage and additive provenance schema with real Jazz runtime. |
| `play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts` | Edit | Cover text/image import, retry without duplicates, provenance conflict, target mismatch, durable cutover, and explicit-to-different fail-closed behavior. |
| `play/tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts` | Edit if needed | Protect peer/cloud acceptance of the post-transition explicit result without private provisioning. |
| plan/contract/review/notes/sprint artifacts | Edit | Keep workflow authority and evidence synchronized. |

### Data Flow

`Room.metadata.jazzRoomId`
→ `JazzChatConnection` request
→ `JazzRuntime.resolveWorldRoom()`
→ existing local/legacy directory entry + different explicit target
→ validate/reopen account-private transition
→ load source + target
→ import missing source messages using provenance markers
→ persist target
→ create explicit directory entry with `previousRoomId` + transition provenance
→ repoint directory record
→ mark transition complete
→ return `source: "explicit"`, `permissionModel: "explicit-existing-v1"`.

### Failure/Resume Rules

- Failure before directory cutover: directory remains source; retry same pair resumes from target provenance markers.
- Failure after some imported messages: retry skips only exact already-imported markers.
- Failure after directory cutover but before journal completion: same explicit resolution is authoritative; finalize matching journal without re-import.
- Different target for same active transition: typed `conflict`.
- Provenance collision with non-equivalent visible metadata: typed `conflict`.
- Target unreadable/unwritable or source unavailable: fail; no directory cutover.
- Existing explicit mapping to a different explicit authority: typed `conflict`.

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---:|---:|---|
| Partial migration after interruption | Medium | High | Source remains directory authority until durable target import; resume by exact provenance. |
| Target cannot read copied image | Medium | High | Re-materialize image under target-readable message owner. |
| Duplicate user-visible messages | Medium | Medium | Dedupe only exact source room/message provenance. |
| Corrupted/mismatched provenance | Low | High | Compare immutable visible metadata and fail typed conflict. |
| Accidental shared-to-shared remap | Low | High | Preserve explicit-existing mismatch conflict. |
| Cross-context race overclaimed | Medium | Medium | Contract explicitly limits guarantee to one-runtime fencing + deterministic journal identity. |

## Task Contracts

- Contract file: `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Review file: `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Notes file: `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Verification command: `repo-harness run verify-contract --contract tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md --strict`

## Handoff

- Checks file: `.ai/harness/checks/latest.json`
- Session handoff: `.ai/harness/handoff/current.md`

## Promotion Gate

- **Merge/PR unit**: one local-to-shared migration protocol and its tests/docs.
- **Rollback surface**: one publication commit; pre-cutover source room remains durable history.
- **Verification boundary**: exact focused Jazz tests + lint + Play typecheck + Repo Harness verify-sprint.
- **Review/acceptance boundary**: frozen exact subject reviewed by Codex and recorded with typed AcceptanceReceipt.
- **High-risk surface**: persistent schema migration, resumable import, directory authority cutover.
- **Why not checklist row**: persistent data migration semantics require an isolated contract/worktree and semantic review.

## Evidence Contract

- **State/progress path**: sprint row, this plan, contract, notes, review, checks, run snapshots.
- **Verification evidence**: exact commands in the contract Verification Plan.
- **Evaluator rubric**: no history loss, no duplicate import on retry or same-origin concurrent runtimes, explicit conflicts stay fail-closed, and no overclaim of cross-device/distributed coordination.
- **Stop condition**: exact verification passes, final external review has no unresolved P1, typed receipt valid, transactional local integration succeeds.
- **Rollback surface**: revert publication commit; no remote push in this Sprint.

## Annotations

- Cross-context first-write coordination remains a future synchronization concern.
- Legacy messages still remain read-only unless they already satisfy the accepted Jazz authorship + owner-authority rules.

## Task Breakdown

- [x] Add additive transition, directory-cutover, and message-provenance schemas.
- [x] Implement resumable source→explicit target history import with image re-materialization.
- [x] Keep the directory on source until target durability; cut over with provenance only after success.
- [x] Add retry/dedupe/conflict/write-authority tests and preserve explicit-to-different fail-closed behavior.
- [ ] Run focused checks, exact Repo Harness verification, semantic review, and local transactional integration.
