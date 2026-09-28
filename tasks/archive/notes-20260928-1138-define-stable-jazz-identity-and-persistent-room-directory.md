> **Archived**: 2026-09-28 11:38
> **Related Plan**: plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
> **Outcome**: Completed
> **Lifecycle**: notes
> **Parent Run ID**: run-20260928-1138
> **Archive Projection V1**: `plans/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md` => `plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/notes/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.notes.md` => `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/contracts/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.contract.md` => `tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/reviews/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.review.md` => `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`

# Implementation Notes: define-stable-jazz-identity-and-persistent-room-directory

> **Status**: Active
> **Plan**: plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
> **Contract**: tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
> **Review**: tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
> **Last Updated**: 2026-09-27 10:42
> **Lifecycle**: notes

## Design Decisions

- Baseline is `b6d6e4023b710edc65d5e123f6c306118d028d7c`.
- Current Jazz BrowserContextManager already persists account credentials under Jazz AuthSecretStorage and exposes `me.$jazz.id`; use that ID for chat authorization identity.
- WorkAdventure user UUID remains presence/avatar correlation only.
- Canonical world identity is raw `Room.key`, which is the resolved room URL without query/hash.
- Directory is a Jazz account-root record keyed by raw world key, not a normalized browser storage key.
- Legacy localStorage pointer is migration input only and remains as a rollback breadcrumb after successful import.
- New room creation is separate from lookup and occurs only for a truly unmapped world.
- New rooms are account-owned and not public/everyone-writer.
- Legacy room ACL is preserved during migration.
- Explicit `JAZZ_GLOBAL_ROOM_ID` adoption also preserves the existing room ACL and records `permissionModel=explicit-existing-v1` so provenance is truthful.
- `JazzRuntimeLocalMutation.test.ts` needs explicit callback typing under the updated runtime surface; `JazzUnsupportedSurface.test.ts` needs the constructor option rename from `roomStorageKey` to `worldKey`. Both are regression-test adaptations, not scope expansion.

## Current-Code Evidence

- `JazzChatConnection.createCurrentUser()` currently chooses chat ID from Matrix local storage, WorkAdventure UUID, then random `jazz-user-<uuid>`.
- `GameManager` currently passes `startRoom.key` as `roomStorageKey`.
- `JazzRuntime.resolveRoomId()` reads localStorage and creates a room on miss.
- `JazzRuntime.createRoom()` currently calls `makePublic()` and adds `everyone` writer.
- Jazz package account schemas support `co.account({ profile, root })` plus `.withMigration(...)`.
- Jazz ContextManager exposes `getCurrentValue()`; browser auth storage persists account ID/secret.

## Deviations

- Explicit existing-room provenance adds permissionModel=explicit-existing-v1; this preserves an externally configured room ACL without misclassifying it as newly account-owned or legacy-pointer imported.
- Two existing regression tests were adapted to the new runtime/constructor typing; no behavior was broadened.

## Verification So Far

- Focused identity/directory/lifecycle: 22/22 tests passed.
- Existing Local First mutation/unsupported-surface regressions: 10/10 tests passed.
- Changed-file ESLint: passed.
- Play TypeScript typecheck: passed.
- git diff --check: passed.
- Strict workflow check: passed.
- Change Assessment: passed after binding exact deterministic and runtime-readback oracles.

## Semantic Review Findings And Corrections

- Codex reviewed subject `sha256:40a6acfaa0eb7e68b64ef03ce3f42556c2792ba9994ee72d9ab69e5e0492adc8` on candidate `4c9648fc0` against base `b6d6e4023`.
- The wrapper reported an empty `findings` array / PASS recommendation, but the raw transcript contained two P2 findings; the raw transcript is authoritative.
- P2: per-runtime single-flight did not prevent two clients from concurrently creating different first rooms. Fix: room-directory entries are now account-scoped Jazz `getOrCreateUnique` values keyed by the raw world key; provisioning returns the canonical winner entry and validates the winner room before returning.
- P2: a rejected provisioning promise remained permanently cached. Fix: both success and rejection clear the in-flight fence; a later call re-runs directory resolution first and only provisions again if the world is still genuinely unmapped.
- Focused post-fix check: Jazz identity/runtime lifecycle tests passed 17/17, changed-file lint passed, and Play typecheck passed.
- The corrected subject requires fresh full exact verification and semantic review before acceptance.
- Second Codex review on subject `sha256:4ca5a607d7bf9cc868df37ee755c474a4f8dc1930648a334e463ad86d8561c8e` / candidate `6de8ee913` returned a raw P1: a newly provisioned account-private room was not discoverable by a different Jazz identity in the same shared world. The wrapper again incorrectly exposed an empty `findings` array/PASS recommendation; the raw transcript is authoritative.
- P1 correction: private provisioning is now strictly local-mode compatibility behavior. `peer`/`cloud` never provision an account-private replacement and reject `account-owned-v1` / `legacy-public-v0` as shared authority.
- P1 correction: the preferred shared-room authority is the resolved WorkAdventure world metadata field `Room.metadata.jazzRoomId`, which is common to all identities resolving that world. The old `JAZZ_GLOBAL_ROOM_ID` remains only a compatibility fallback when no per-world metadata ID is present.
- Focused shared-mode tests prove unmapped peer mode never calls provisioning, peer mode rejects a private directory entry, peer mode accepts an `explicit-existing-v1` room, and metadata room IDs are trimmed/type-checked.
- This P1 correction again requires a fresh exact verification and semantic review before acceptance.

- Final Codex review on subject `sha256:22425976d3d9b1b1497ab5b0bb0150b693f849e84fb58ba9fc3d76c84cfd6b08` / candidate `2a80c3035` returned a raw P1: the old lossy normalized legacy pointer key could map distinct raw worlds to the same room.
- P1 correction: legacy migration now acquires an account-private Jazz `JazzLegacyPointerClaim.getOrCreateUnique` value keyed by the old `legacyStorageKey`. The canonical claim stores the exact raw `worldKey` and `roomId`; a colliding world or room gets a typed conflict before any directory entry is written.
- Same-account/local-node Jazz schema coverage proves repeated use of one lossy legacy key resolves to one deterministic claim identity and preserves the first observed raw-world/room values; runtime coverage proves a conflicting claim fails closed without directory persistence or room creation. This is not claimed as a cross-context consensus primitive.
- Focused post-fix checks: 21/21 identity/directory plus runtime lifecycle tests passed, changed-file ESLint passed, Play typecheck passed, and `git diff --check` passed.
- This P1 correction requires fresh full exact verification and semantic review before acceptance.

## Resumed Lifecycle Hardening

- On session resume after exact verification of 4ad38b45d, the worktree contained a partial uncommitted destroyed guard in JazzRuntime.ts. No retained semantic-review transcript or receipt attributed that partial edit to a reviewer, so this note does not claim reviewer provenance.
- The guard was completed as defensive lifecycle hardening: destroy() is idempotent and terminal; new runtime work fails immediately after teardown; async initialization, room resolution/provisioning, image work, and directory persistence re-check teardown after awaited I/O before continuing.
- Added lifecycle coverage proves post-teardown entry points reject and an in-flight provisioning operation cannot resume into room creation after teardown.
- Focused JazzRuntimeLifecycle.test.ts: 15/15 passed; focused changed-file ESLint passed.

## Follow-up Read-only Audit Corrections

- A user-supplied read-only follow-up audit of candidate `b9358b191` identified that the contract overstated Jazz `getOrCreateUnique` as a cross-client before-return consensus barrier. Follow-up runtime-readback on `d4d69bc4b` then disproved the weaker value-convergence wording too: independent same-account contexts derived the same unique CoValue ID but retained different concurrently initialized `roomId` values. The contract is therefore narrowed to one-runtime single-flight plus deterministic cross-context CoValue identity only. Cross-context first-write serialization, initial-value reconciliation, and losing-candidate handoff remain deferred to later synchronization/coordinator work.
- Added a real independent-context Jazz test using two `TestJazzContextManager` instances with the same account credentials and asynchronous test-sync peers. The supported invariant is intentionally narrow: both contexts derive the same unique CoValue ID. The test does not assert concurrent initial `roomId` value consensus.
- The same audit identified a legacy-author migration regression: switching `currentUser.chatId` to the Jazz account ID made old self-authored messages appear remote. Historical local chat ID and WorkAdventure UUID are now presentation aliases only, so old self-authored messages still render as mine.
- Mutation authority is separate from presentation: new Jazz messages persist `authorAccountId` from the active Jazz account and are owned by a dedicated author-owned Jazz group that inherits the room group as reader only. Runtime edit/delete requires both the marker to equal the current Jazz account and that account to have write/admin/manager role on the message owner group. Legacy messages without that owner/marker shape are readable and may render as mine, but are read-only; forged marker strings with reader-only ACL also fail.
- Earlier focused checks were green before the runtime-readback exposed the overclaim. After narrowing the independent-context invariant to deterministic CoValue identity only, the narrowed real two-context test passed five consecutive runs. All acceptance evidence is still regenerated on the next frozen candidate; no prior aggregate is reused.
- Repository-wide `svelte-check` is not used as acceptance evidence because the checkout has unrelated pre-existing Svelte migration/type failures across Matrix/UI/map-editor surfaces; the task instead carries a scoped compiler check for the only changed Svelte file.

## Final Semantic Review Corrections

- Codex review of candidate `90a2c7b81` / subject `sha256:8b31da47aa02bd939ae1349378cd1a347b7fce73edaef5632e51718373086a47` returned a wrapper PASS with an empty top-level `findings` array, but the raw transcript contained two P2 findings; the raw transcript is authoritative.
- P2: edited text was recreated under the broader room owner instead of the message author group. Fix: replacement `CoPlainText` now uses `message.$jazz.owner`, preserving the message ACL boundary through edits.
- P2: same-world single-flight reused an in-flight promise even when `explicitRoomId` or other resolution inputs differed. Fix: resolution/provision fences now store a normalized request key (`legacyStorageKey`, `explicitRoomId`, `roomName`); only equivalent requests share the promise and mismatched concurrent inputs fail with typed `conflict`.
- Added direct lifecycle regressions for mismatched resolution and provisioning requests, plus a mutation assertion that edited text is created under the message owner. Affected post-fix tests: 23/23 passed.
- Fresh full exact verification and semantic review are required after these P2 corrections before acceptance.

## Evidence Links

- Checks: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`

## Latest Semantic Review Correction

- Codex review of candidate `630ee5de5` / subject `sha256:beddc38b939ff9856cee4e778ebb80f630ed7ffba3b89f435fbdea43e8ea26c8` returned one P2: `sendText()` could throw synchronously before returning its declared `Promise<void>`, bypassing `JazzChatRoom.sendMessage(...).catch(...)`.
- The same promise-contract risk applied to `removeMessage()`, whose caller also attaches `.catch()`. Both runtime methods are now `async`, so lifecycle/not-loaded failures reject through the promise API instead of escaping synchronously.
- The teardown regression now asserts rejected promises for both text send and message removal. Focused affected tests passed 22/22, changed-file ESLint passed, and Play typecheck passed.
- Fresh full exact verification and semantic review are required for the amended candidate before acceptance.

## Lazy Jazz Schema Boundary Correction

- Codex review of candidate `72725f398` / subject `sha256:bf8d83b72d3c2d7e6229fa64ff5fa9175a9e134f6487a426abf7fa89b4cda402` returned one P2: the new `JazzSchemas.ts` module statically imports `jazz-tools`, and `JazzRuntime.ts` statically importing that schema module pulled Jazz tooling into the eager frontend graph.
- `JazzRuntime.ts` now keeps only an erased type-only schema import and dynamically imports `./JazzSchemas` inside runtime initialization alongside `jazz-tools`, `jazz-tools/browser`, and `jazz-tools/media`.
- Runtime account, directory-entry, and legacy-claim operations resolve their schema values from that dynamically loaded module. The disabled-feature import boundary is therefore preserved while schema behavior remains unchanged.
- Focused identity/directory/lifecycle/mutation coverage passed 33/33; changed-runtime ESLint and Play typecheck passed.
- Fresh full exact verification and semantic review are required for the amended candidate before acceptance.

## Closeout State Reconciliation

- Repo Harness transactional closeout requires a verified contract metadata status of `Active` or `Fulfilled`; archive-workflow itself promotes `Active` to `Fulfilled`. This task was still marked `Partial` after implementation despite exact verification and semantic acceptance.
- The contract metadata status is corrected from `Partial` to `Active` before closeout. Because AcceptanceReceipt binds the contract bytes, the prior receipt is intentionally treated as stale and fresh exact verification plus semantic acceptance are required before integration.
