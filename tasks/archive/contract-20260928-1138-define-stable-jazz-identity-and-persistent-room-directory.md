> **Archived**: 2026-09-28 11:38
> **Related Plan**: plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
> **Outcome**: Completed
> **Lifecycle**: contract
> **Parent Run ID**: run-20260928-1138
> **Archive Projection V1**: `plans/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md` => `plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/notes/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.notes.md` => `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/contracts/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.contract.md` => `tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Archive Projection V1**: `tasks/reviews/20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.review.md` => `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`

# Task Contract: define-stable-jazz-identity-and-persistent-room-directory

> **Status**: Fulfilled
> **Plan**: plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
> **Task Profile**: code-change
> **Owner**: test
> **Capability ID**: root
> **Last Updated**: 2026-09-27 10:41
> **Review File**: `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
> **Notes File**: `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`

## Why

The accepted Local First implementation persists each Jazz room behind a browser `localStorage` pointer derived from `Room.key`, while `JazzRuntime.resolveRoomId()` creates a replacement room whenever that pointer is absent. `JazzChatConnection.createCurrentUser()` can also fall back to a fresh random `jazz-user-<uuid>`. Those behaviors are sufficient for a single browser but are not a stable Shared Jazz domain: identity can drift, normalized pointer keys can collide, and missing metadata can silently fork history.

This task establishes the durable identity + room-directory domain that later LAN/multi-device synchronization can consume without changing room identity again.

## Goal

Implement a stable Jazz account identity and account-private persistent room directory such that:

1. the Jazz account ID is the chat authorization identity;
2. the canonical WorkAdventure world key resolves through an account-owned Jazz directory;
3. valid legacy browser-local room pointers are adopted without history loss;
4. missing/inaccessible/denied known rooms never cause implicit replacement creation;
5. first-room creation is an explicit provisioning operation only for an unmapped world in `local` sync mode; share-capable `peer`/`cloud` modes never privately provision;
6. share-capable modes resolve a world-scoped authoritative room from `Room.metadata.jazzRoomId` (preferred) or the legacy deployment-wide `JAZZ_GLOBAL_ROOM_ID` fallback and reject private/legacy-only mappings;
7. concurrent resolution/provisioning inside one runtime is single-flight; private local-mode first-room provisioning is not a cross-browser or cross-device consensus mechanism and MUST NOT be used as shared-mode authority;
8. transient local provisioning persistence failures can recover by re-resolving the directory on retry instead of pinning the runtime to a rejected promise;
9. directory/private metadata and shared room content have explicit permission boundaries.

## Decision-Complete Domain Model

### Account identity

- Jazz's persisted browser account is authoritative for chat identity.
- After `JazzBrowserContextManager.createContext()`, obtain the account from `manager.getCurrentValue()`; in non-guest mode it must expose `me.$jazz.id`.
- `JazzChatConnection.currentUser.chatId` MUST equal that Jazz account ID.
- WorkAdventure `localUser.uuid` remains `ChatUser.uuid` for player/presence correlation only. It MUST NOT authorize Jazz room access or select a room directory.
- The existing random `jazz-user-<uuid>` fallback is removed.
- Missing Jazz account identity after runtime initialization is terminal `ON_ERROR`; do not synthesize an identity.

### Canonical world key

- The canonical world key is exactly `Room.key`: the resolved WorkAdventure room URL with search/hash removed.
- Do not use `mapUrl`, room display name, or lossy normalized storage keys as directory identity.
- The directory record key is the raw canonical world-key string. This avoids normalization collisions.
- Add `worldKeyVersion: 1` to directory metadata so future derivation changes can migrate explicitly.

### Jazz schemas

Introduce a WorkAdventure Jazz account schema and directory schemas:

- `WorkAdventureJazzAccount = co.account({ profile: co.profile(), root: WorkAdventureJazzAccountRoot })`
- `WorkAdventureJazzAccountRoot` contains `roomDirectory`.
- `JazzRoomDirectory = co.record(z.string(), JazzRoomDirectoryEntry)`, keyed by canonical world key.
- `JazzLegacyPointerClaim` is an account-owned unique CoValue keyed by the old lossy `legacyStorageKey`; it stores the exact raw `worldKey` and `roomId` that claimed that legacy key.
- Each directory entry is account-scoped unique with key `wa:jazz:room-directory-entry:v1:<raw-world-key>`. Jazz `getOrCreateUnique` gives independent contexts the same deterministic CoValue ID, but this task does NOT treat concurrent initial field values as cross-context consensus. The directory record points to the locally resolved unique entry; shared modes require an explicit external room authority.
- `JazzRoomDirectoryEntry` contains:
  - `schemaVersion: 1`
  - `worldKeyVersion: 1`
  - `worldKey: string`
  - `roomId: string`
  - `roomName?: string`
  - `permissionModel: "account-owned-v1" | "legacy-public-v0" | "explicit-existing-v1"`
  - `createdAt: number`
  - `updatedAt: number`
  - `legacyStorageKey?: string`
- Account schema migration MUST create missing root/directory for already-existing Jazz anonymous accounts without replacing account credentials.
- New Jazz messages carry optional `authorAccountId`; the runtime sets it from the active Jazz account. Each new message is owned by a dedicated Jazz group created by that account, with the room owner group inherited as `reader` only. Message text/images, including replacement text created during edits, use that same message owner boundary. Mutation requires both `authorAccountId` equality and an `admin`/`manager`/`writer` role for the active Jazz account on the message owner group. Legacy messages without this marker/owner shape remain readable but are not mutable merely because their historical `senderId` matches an old WorkAdventure/Matrix identity.

### Privacy and sharing boundary

- Account root + room directory are private account-owned Jazz values. Do not add `everyone` to their groups.
- New rooms provisioned in `local` mode are compatibility-only account-owned values; do NOT call `makePublic()` and do NOT add `everyone` writer. They MUST NOT be treated as authoritative shared-world rooms later.
- Share-capable `peer`/`cloud` modes require an explicitly shared existing room. The preferred world authority is resolved WorkAdventure room metadata `jazzRoomId`; `JAZZ_GLOBAL_ROOM_ID` is a legacy deployment-wide fallback. An adopted authoritative room is recorded as `explicit-existing-v1` and keeps its existing Jazz ACL.
- This task does not add other members or invent a client-generated shared owner. Future LAN/shared-membership work must explicitly manage member permissions on the authoritative shared room.
- A migrated legacy room keeps its existing ACL/group unchanged so migration cannot destroy access/history. Mark the entry `legacy-public-v0`; it remains local-history provenance and is not sufficient shared-mode authority.
- Directory metadata, legacy-pointer claims, migration provenance, and account credentials are private. Messages/images remain in the room value selected by the applicable mode.
- Historical self-attribution is presentation-only: the connection may recognize the previous local chat ID / WorkAdventure UUID so old messages still render as the current user. Edit/delete authorization MUST instead require both the message `authorAccountId` to equal the active Jazz account ID and Jazz write-capable membership on that message’s dedicated owner group. Arbitrary legacy sender strings or forged author strings are never mutation authority.

### Room resolution state machine

Replace create-on-miss resolution with explicit states.

`resolveWorldRoom(worldKey, legacyStorageKey, explicitRoomId?)` returns one of:

- `available(roomId, source: "directory" | "legacy" | "explicit")`
- `unmapped`
- throws/returns typed `unavailable` for a known room that cannot load
- throws/returns typed `denied` when Jazz reports unauthorized access
- throws `conflict` if an explicit room ID disagrees with an existing directory entry or a lossy legacy pointer key is already claimed by a different raw world/room

Rules:

1. Directory entry wins. Validate/load its exact `roomId`. If denied/unavailable, stop. Never inspect legacy pointer and never create.
2. With no directory entry, if `explicitRoomId` is configured, validate/load it. If authorized, persist it as the directory entry. If denied/unavailable, stop without fallback.
3. With no directory/explicit entry, read the exact legacy key `wa:jazz:main:<normalizeStorageKey(previous roomStorageKey)>`.
4. If a legacy pointer exists, validate/load that exact room, then acquire `JazzLegacyPointerClaim.getOrCreateUnique` with account-scoped key `wa:jazz:legacy-pointer-claim:v1:<legacyStorageKey>`. The canonical claim MUST contain the same raw `worldKey` and `roomId`; a claim owned by a different raw world or room is a typed `conflict` and migration stops before the directory is written. This makes the old lossy normalized key one-to-one within the Jazz account even when raw worlds such as `a:b` and `a/b` collide. If the claim matches, persist the directory entry with `legacyStorageKey` and `permissionModel=legacy-public-v0`. Do not delete the legacy pointer in this task; it remains a rollback breadcrumb but is no longer consulted once a directory entry exists.
5. Only if directory, explicit ID, and legacy pointer are all absent is the state `unmapped`.
6. In `local` sync mode only, the connection layer may call `provisionWorldRoom(worldKey,...)` for `unmapped`. Provisioning creates an `account-owned-v1` candidate room, waits for room persistence, then calls `JazzRoomDirectoryEntry.getOrCreateUnique` with the account-scoped raw-world unique key. Within one runtime the single-flight fence ensures all callers return the same result. This local compatibility path makes no cross-browser or cross-device first-write guarantee.
7. In `peer` or `cloud` sync mode, `unmapped` is terminal: never call private provisioning. An available entry is accepted only when `permissionModel=explicit-existing-v1`; `account-owned-v1` and `legacy-public-v0` are rejected as non-authoritative for shared sync.
8. If local directory persistence fails after room creation, initialization fails and no legacy pointer is written. The per-runtime in-flight fence MUST be cleared on rejection. A retry MUST re-run directory resolution first; if a canonical entry is now visible it is reused, and a new candidate is allowed only if the world still resolves as truly `unmapped`.
9. Concurrent local resolution/provisioning for the same world within one runtime MUST serialize through one in-flight operation only when the resolution inputs are equivalent (`legacyStorageKey`, `explicitRoomId`, and `roomName`). A concurrent same-world request with different inputs MUST fail with typed `conflict` rather than reuse another request’s result or start a competing provision. `getOrCreateUnique` is used for deterministic identity inside that account state, but this task does not treat it as a distributed compare-and-set barrier across independent contexts. Cross-context first-write coordination and reconciliation are deferred to the later LAN synchronization task; `peer`/`cloud` avoid this ambiguity by requiring an explicit existing shared-room authority and never private-provisioning.

### Shared-world authority and legacy override

- Preferred authority: resolved WorkAdventure `Room.metadata.jazzRoomId`. Because room metadata is resolved per WorkAdventure world/room, all Jazz identities entering that world receive the same room candidate. Whitespace-only/non-string metadata is ignored.
- `JAZZ_GLOBAL_ROOM_ID` remains supported as a compatibility fallback when no metadata room ID exists; it is not world-scoped and should only be used where one deployment-wide room is intentional.
- Neither authority bypasses the account directory: a successfully adopted explicit existing room is cached as `permissionModel=explicit-existing-v1`; its existing Jazz ACL is preserved.
- If a directory entry already exists and differs from the current authoritative candidate, initialization fails with a conflict rather than overwriting history.
- In `peer`/`cloud`, an account-private or legacy-only directory entry is not sufficient authority and initialization fails closed.

## Scope

- In scope:
  - WorkAdventure Jazz account schema/root/directory schemas.
  - Runtime access to the active Jazz account ID.
  - Stable `ChatUser.chatId` from Jazz account ID.
  - Canonical `Room.key` passed into Jazz connection as `worldKey`.
  - Directory-based room resolution, local-only explicit provisioning, and shared-mode authority gating.
  - WorkAdventure `Room.metadata.jazzRoomId` as the preferred world-scoped shared-room authority, with `JAZZ_GLOBAL_ROOM_ID` as compatibility fallback.
  - Legacy `wa:jazz:main:*` pointer adoption.
  - Typed unavailable/denied/conflict failures.
  - Account-private directory vs shared-room permission behavior.
  - Focused unit/integration tests.
- Out of scope:
  - LAN peer/server discovery or LAN sync transport.
  - Cross-browser/cross-device/offline first-write serialization, initial-value consensus, and live handoff from a losing locally provisioned candidate. This task proves deterministic unique CoValue identity only; concurrent independent-context value reconciliation is deferred to the later synchronization/coordinator work.
  - Multi-device credential exchange/sign-in UX.
  - Direct/private-message UI.
  - User/room search UI.
  - Matrix migration/interoperability.
  - Rewriting ACLs on migrated legacy rooms.
  - Deleting legacy pointer keys.
  - General WorkAdventure authentication redesign.
- Taste constraints:
  - Minimal changes around Jazz domain files.
  - Fail closed; never repair missing/inaccessible known rooms by creating substitutes.
  - Keep migration idempotent and re-entrant.

## Stop Conditions

- Stop if implementation requires LAN transport, server-side persistence, or private-message UI.
- Stop if existing Jazz credentials must be regenerated/replaced to adopt the custom account schema.
- Stop if a valid legacy room cannot be loaded under the existing Jazz account without destructive mutation.
- Stop if an Exit Criteria command cannot run in this environment.
- Stop if Goal, Scope, or Exit Criteria become contradictory.

## Falsifier

This direction is wrong if an existing Jazz anonymous account cannot be reopened using the custom account schema while retaining its existing account ID and room access. Cheapest proof: a focused test using the installed Jazz account migration/context API must demonstrate same account ID before/after schema migration before wiring GameManager.

## Workflow Inventory

- Source plan: `plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md`
- Sprint: `plans/sprints/20260927-1030-shared-jazz-domain-foundation.sprint.md`
- Deferred-goal ledger: `tasks/todos.md`
- Review file: `tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
- Notes file: `tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md`
- Checks file: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`
- Scope gate: edit only Allowed Paths.
- Completion gate: exact verification, semantic review, AcceptanceReceipt, transactional finish, sprint row completion.

## Change Assessment

```json
{"protocol":1,"oracles":[{"id":"jazz-identity-directory-focused","kind":"deterministic_test","paths":["*"]},{"id":"jazz-directory-runtime-readback","kind":"runtime_readback","paths":["*"]}]}
```

## Acceptance Policy

```json
{"protocol":2,"reviewer":"Codex","source":"codex-review","user_waiver":"allowed"}
```

## Allowed Paths

```yaml
allowed_paths:
  - plans/archive/plan-20260927-1031-define-stable-jazz-identity-and-persistent-room-directory.md
  - plans/sprints/20260927-1030-shared-jazz-domain-foundation.sprint.md
  - tasks/archive/contract-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
  - tasks/archive/review-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
  - tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
  - tasks/todos.md
  - play/src/front/Chat/Components/Room/MessageOptions.svelte
  - play/src/front/Chat/Connection/Jazz/schema.ts
  - play/src/front/Chat/Connection/Jazz/JazzSchemas.ts
  - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
  - play/src/front/Chat/Connection/Jazz/JazzChatConnection.ts
  - play/src/front/Chat/Connection/Jazz/JazzChatRoom.ts
  - play/src/front/Chat/Connection/Jazz/JazzChatMessage.ts
  - play/src/front/Phaser/Game/GameManager.ts
  - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts
  - play/tests/front/Phaser/Game/GameManagerJazzPolicy.test.ts
```

## Evidence Requirements

```yaml
evidence_requirements:
  benchmark: not_applicable
```

## Delegation Contract

```yaml
delegation:
  budget:
    tokens: null
    runner_invocations: null
    wall_time_minutes: 90
  permission_scope:
    mode: inherit_allowed_paths
    writable_paths: []
    network: inherited
  roles:
    parent:
      mode: narrate_and_gatekeep
      purpose: approval_checkpoint_owner
    explorer:
      mode: read_only
      purpose: codebase_research
    worker:
      mode: edit_within_allowed_paths
      purpose: implementation
    verifier:
      mode: read_only
      purpose: exit_criteria_review
  runner:
    preferred:
      - subagent
    fallback: null
    brief_is_authoritative: true
```

## Exit Criteria (Machine Verifiable)

```yaml
exit_criteria:
  files_exist:
    - play/src/front/Chat/Connection/Jazz/JazzSchemas.ts
    - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
    - play/src/front/Chat/Connection/Jazz/JazzChatConnection.ts
    - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
  artifacts_exist:
    - tasks/archive/notes-20260928-1138-define-stable-jazz-identity-and-persistent-room-directory.md
```

## Verification Plan

```json
{
  "protocol": 1,
  "checks": [
    {
      "id": "jazz-identity-directory-focused",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Phaser/Game/GameManagerJazzPolicy.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Proves stable Jazz account identity, directory resolution, local-only provisioning, shared-mode authority gating, per-world metadata authority, concurrency, and fail-closed room behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-journal-regression",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Protects the already accepted local Jazz messaging and unsupported-surface behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-changed-files-lint",
      "kind": "command",
      "command": "(cd play && ../node_modules/.bin/eslint src/front/Chat/Connection/Jazz/schema.ts src/front/Chat/Connection/Jazz/JazzSchemas.ts src/front/Chat/Connection/Jazz/JazzRuntime.ts src/front/Chat/Connection/Jazz/JazzChatConnection.ts src/front/Chat/Connection/Jazz/JazzChatRoom.ts src/front/Chat/Connection/Jazz/JazzChatMessage.ts src/front/Phaser/Game/GameManager.ts tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts tests/front/Phaser/Game/GameManagerJazzPolicy.test.ts --no-warn-ignored)",
      "cwd": ".",
      "phase": "preflight",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Validates the exact changed TypeScript surfaces.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-message-options-svelte",
      "kind": "command",
      "command": "(cd play && node --input-type=module -e 'import fs from \"node:fs/promises\"; import { compile, preprocess } from \"svelte/compiler\"; import { vitePreprocess } from \"@sveltejs/vite-plugin-svelte\"; const filename=\"src/front/Chat/Components/Room/MessageOptions.svelte\"; const source=await fs.readFile(filename,\"utf8\"); const processed=await preprocess(source,vitePreprocess(),{filename}); compile(processed.code,{filename,generate:false}); console.log(\"MessageOptions.svelte scoped compile: PASS\");')",
      "cwd": ".",
      "phase": "preflight",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Validates the changed Svelte message-options component with the installed Svelte compiler and TypeScript preprocessing without relying on the repository-wide svelte-check baseline, which currently has unrelated pre-existing failures.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-directory-runtime-readback",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Runtime-readback oracle: exercises real Jazz account migration, private account-root directory creation, raw world-key persistence, and migration provenance against the installed Jazz runtime.",
      "inputs": { "env": [] }
    },
    {
      "id": "play-typecheck",
      "kind": "command",
      "command": "npm --prefix play run typecheck",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Checks Jazz schema/runtime/connection integration against WorkAdventure TypeScript contracts.",
      "inputs": { "env": [] }
    }
  ]
}
```

## Acceptance Notes (Human Review)

- Functional behavior:
  - reload keeps the same Jazz account ID and same world room ID;
  - valid legacy pointer adopts exact existing room/history only after acquiring the account-private unique legacy-key claim; a colliding raw world fails closed and cannot import that room;
  - known denied/unavailable room never creates a replacement;
  - only a truly unmapped `local` world can explicitly provision a private room;
  - `peer`/`cloud` never private-provision and reject `account-owned-v1` / `legacy-public-v0` as shared authority;
  - resolved `Room.metadata.jazzRoomId` is the preferred per-world shared-room authority; `JAZZ_GLOBAL_ROOM_ID` is compatibility fallback;
  - an explicitly shared room is cached as `explicit-existing-v1` while preserving its existing ACL;
  - directory is account-private; local new room is not public/everyone-writer;
  - independent same-account Jazz contexts derive the same deterministic unique directory CoValue ID; this task explicitly does not claim that conflicting concurrent initial `roomId` values converge or are authoritative;
  - legacy self-authored messages preserve "mine" presentation through historical identity aliases but remain read-only unless they carry the current Jazz `authorAccountId` and the active account has write-capable membership on the message owner group.
- Edge cases:
  - authoritative room conflicts with an existing directory entry;
  - lossy legacy normalized key is migration input only;
  - local directory persistence failure after room creation;
  - concurrent local initialization/provisioning within one runtime;
  - independent contexts derive one deterministic unique CoValue ID but may hold conflicting initial values until a future coordination/reconciliation layer;
  - legacy sender ID matches current user's old identity but lacks Jazz account author marker;
  - shared-mode attempt with only local/private history;
  - custom account schema migration on an existing anonymous Jazz account.
- Regression risks:
  - tests/UI relying on old WorkAdventure/Matrix-derived chat ID;
  - deployments enabling `peer`/`cloud` without world metadata or a deliberate global fallback now fail closed instead of creating divergent per-account rooms;
  - Jazz loading API may distinguish unavailable vs unauthorized asynchronously.

## Rollback Point

- Base: `b6d6e4023b710edc65d5e123f6c306118d028d7c`
- Revert strategy: revert only the task publication commit; legacy local pointers remain retained as rollback breadcrumbs.
