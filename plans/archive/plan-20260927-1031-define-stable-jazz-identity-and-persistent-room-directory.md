> **Archived**: 2026-09-28 11:38
> **Related Plan**: plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
> **Outcome**: Completed
> **Lifecycle**: plan
> **Parent Run ID**: run-20260928-1138
> **Archive Projection V1**: `plans/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md` => `plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/notes/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.notes.md` => `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/contracts/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.contract.md` => `tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/reviews/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.review.md` => `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`

# Plan: Define stable Jazz identity and persistent room directory

> **Status**: Archived
> **Created**: 20260927-1031
> **Slug**: define-stable-jazz-identity-and-persistent-room-directory
> **Planning Source**: repo-harness-sprint
> **Orchestration Kind**: sprint-task
> **Source Ref**: sprint:plans/sprints/20260927-1030-shared-jazz-domain-foundation.sprint.md#define-stable-jazz-identity-and-persistent-room-directory
> **Artifact Level**: work-package
> **Promotion Reason**: worktree_boundary
> **Verification Boundary**: focused Jazz tests, changed-file lint, Play typecheck, strict contract verification
> **Rollback Surface**: revert this task publication commit; retained legacy pointers remain recovery breadcrumbs
> **Spec**: `docs/spec.md`
> **Task Contract**: `tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Task Review**: `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Implementation Notes**: `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`

## Agentic Routing

- Selected route: contract worktree.
- Routing reason: domain-model change across Jazz account schema, runtime resolution, connection identity, and focused tests.
- P1 map: `JazzChatConnection` identity/current room init, `JazzRuntime` context + room creation/pointers, `GameManager` world key.
- P2 trace: current fallback random chat ID; normalized browser pointer; silent create-on-miss; public everyone-writer room group.
- P3 decision: use persisted Jazz account identity + account-private Jazz directory; preserve legacy room ACL/history; keep private provisioning local-only; require a world-scoped explicit shared-room authority before peer/cloud synchronization.

## Workflow Inventory

- Active plan: this file
- Sprint: `plans/sprints/20260927-1030-shared-jazz-domain-foundation.sprint.md`
- Contract: `tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
- Review: `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
- Notes: `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
- Deferred ledger: `tasks/todos.md`
- Checks: `.ai/harness/checks/latest.json`
- Runs: `.ai/harness/runs/`

## Approach

### Strategy

1. Define WorkAdventure Jazz account/root/directory schemas with account migration.
2. Retain the created Jazz context manager and expose stable active account ID/root.
3. Replace `resolveRoomId` create-on-miss with directory state resolution plus separate local-only explicit provisioning.
4. Pass raw canonical `Room.key` from GameManager and prefer per-world `Room.metadata.jazzRoomId` as the shared-room authority, with the old deployment-wide room ID only as fallback.
5. Initialize `JazzChatConnection.currentUser` from the Jazz account ID after runtime init.
6. Adopt a valid legacy local pointer idempotently; never delete it here.
7. Fail closed for directory/explicit/legacy denied or unavailable rooms; never fall through to provisioning.
8. In local mode, create new rooms account-owned without public/everyone-writer ACL; in peer/cloud, never private-provision and require an `explicit-existing-v1` authority.
9. Add focused tests for identity, reload, migration, denial/unavailable/conflict, local provisioning, shared-mode gating, metadata authority, concurrency, and privacy boundary.
10. Re-run existing Local First Jazz regression tests and typecheck.

### Trade-offs

| Choice | Decision | Reason |
|---|---|---|
| WorkAdventure UUID as chat identity | Reject | Presence identity is not Jazz authorization identity and may not map across Jazz credentials. |
| Jazz account ID | Use | Already persisted/reopened by Jazz AuthSecretStorage and is the true room principal. |
| localStorage directory | Reject | Recreates a browser-only pointer layer and cannot naturally extend to shared sync. |
| Account-root Jazz directory | Use | Private, durable, and automatically follows Jazz persistence/sync semantics later. |
| Rewrite legacy room ACL | Reject | Risks history/access loss during migration. |
| Preserve legacy ACL + mark provenance | Use | Lossless/idempotent migration; future ACL hardening remains explicit. |
| Silent create on lookup miss/error | Reject | Can fork history. |
| Private provisioning in local mode only | Use | Preserves the accepted single-device release while preventing peer/cloud clients from forking one private room per Jazz identity. |
| Per-world `Room.metadata.jazzRoomId` as shared authority | Use | All identities resolving the same WorkAdventure room receive the same room candidate without adding a LAN/server dependency. |

## Detailed Design

### Files

- `JazzSchemas.ts`: WorkAdventure account/root, directory, entry schemas and v1 metadata.
- `JazzRuntime.ts`: context/account access, directory migration/resolution, typed room load result, local provisioning, single-flight, permission provenance.
- `JazzChatConnection.ts`: world-key options, post-runtime stable current user, local/shared-mode resolution gate.
- `GameManager.ts`: pass `startRoom.key` as raw canonical world key and resolve `Room.metadata.jazzRoomId` before the legacy global fallback.
- Focused Jazz tests plus `GameManagerJazzPolicy.test.ts` for metadata authority.

### State flow

Jazz browser credentials → stable Jazz account → account root → private room directory[raw Room.key] → exact room ID → authorized room subscription.

Legacy path only when directory entry is absent:
legacy localStorage pointer → exact room load/authorization → directory import → normal directory flow.

No-known-room path:
- `local`: directory absent + explicit absent + legacy absent → `unmapped` → private local provisioning → persist room → persist account directory entry.
- `peer`/`cloud`: directory absent + world metadata/global explicit authority absent + legacy/private-only mapping absent → terminal unavailable; no private provisioning.

Shared-authority path:
`Room.metadata.jazzRoomId` (preferred) or legacy `JAZZ_GLOBAL_ROOM_ID` → validate exact room → cache `explicit-existing-v1` in private account directory → shared-mode may initialize.

Known-room failures:
directory/explicit/legacy known ID → unavailable/denied/conflict → terminal initialization error; no creation. In shared mode, `account-owned-v1` / `legacy-public-v0` are also terminal because they are not shared authority.

## Risk Assessment

| Risk | Impact | Mitigation |
|---|---|---|
| Custom account schema fails on existing account | Critical | Falsifier test first; stop before GameManager wiring if account ID changes or access breaks. |
| Duplicate room creation | High | Per-world single-flight resolution/provision map + concurrency test. |
| Legacy history orphaned | High | Import exact room ID; keep pointer; never rewrite legacy room ACL. |
| Directory exposed publicly | High | Account-owned root/record, no everyone member; permission-focused test. |
| UI assumes pre-init currentUser | Medium | Getter/backing field with lifecycle test; GameManager publishes connection only after init. |

## Evidence Contract

- **State/progress path**: this plan, the task contract, implementation notes, review, sprint row, and deferred ledger.
- **Verification evidence**: `.ai/harness/checks/latest.json`, `.ai/harness/runs/`, and the exact commands in the contract Verification Plan.
- **Evaluator rubric**: same Jazz account + canonical world resolves the same room after reload; valid legacy pointer imports exact history; known denied/unavailable rooms fail closed; only unmapped local worlds privately provision; peer/cloud require a per-world explicit shared authority and never accept private/legacy-only mappings; directory is account-private and local new rooms are not public/everyone-writer.
- **Stop condition**: any falsifier/stop condition in the contract is hit, or exact verification/semantic acceptance fails.
- **Rollback surface**: revert only the task publication commit; retained legacy browser pointers remain recovery breadcrumbs.

## Task Breakdown

- [x] Add account/directory schemas with migration for existing accounts.
- [x] Expose stable Jazz account ID/root from runtime.
- [x] Add typed room load/authorization result.
- [x] Implement directory resolution and exact legacy adoption.
- [x] Implement explicit single-flight provisioning only for unmapped worlds.
- [x] Remove public/everyone-writer defaults from newly provisioned rooms.
- [x] Initialize current ChatUser from stable Jazz account ID.
- [x] Pass canonical raw `Room.key` from GameManager.
- [x] Add focused identity/directory/migration/failure/privacy tests.
- [x] Run contract verification plan and semantic acceptance.
