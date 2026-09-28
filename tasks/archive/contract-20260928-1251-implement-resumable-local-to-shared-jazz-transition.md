> **Archived**: 2026-09-28 12:51
> **Related Plan**: plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
> **Outcome**: Completed
> **Lifecycle**: contract
> **Parent Run ID**: run-20260928-1251
> **Archive Projection V1**: `plans/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md` => `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/notes/20260928-1204-implement-resumable-local-to-shared-jazz-transition.notes.md` => `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1204-implement-resumable-local-to-shared-jazz-transition.contract.md` => `tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1204-implement-resumable-local-to-shared-jazz-transition.review.md` => `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`

# Task Contract: implement-resumable-local-to-shared-jazz-transition

> **Status**: Fulfilled
> **Plan**: plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
> **Task Profile**: code-change
> **Owner**: test
> **Capability ID**: root
> **Last Updated**: 2026-09-28 12:04
> **Review File**: `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Notes File**: `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
> **Exemplar**: `docs/reference-configs/contract-brief-example.md`

## Why

The accepted Shared Jazz foundation deliberately fails closed when a world already maps to local/legacy history and a later explicit shared room is configured. That protects history from silent replacement but blocks the supported path from single-device local mode into peer/cloud sharing. This task adds a history-preserving, resumable transition protocol that imports source history before directory cutover and keeps the earlier cross-context/legacy-authority boundaries explicit.

## Goal

Implement a resumable local/legacy-to-explicit-shared Jazz room transition for one persisted account/world:

- preserve readable text/image history in the authoritative explicit target;
- identify imported messages by exact source room + source message ID provenance;
- resume after interruption without duplicate imported messages;
- fail typed `conflict` for target/provenance mismatches;
- keep the source room authoritative until target history is durably synchronized;
- cut the account directory over to a fresh `explicit-existing-v1` entry carrying previous-room/transition provenance;
- preserve the existing fail-closed behavior for `explicit-existing-v1 -> different explicit`.

## Scope

- In scope:
  - additive account-root transition schema and migration;
  - additive directory cutover provenance fields;
  - additive message migration provenance fields;
  - one-runtime local/legacy→explicit transition orchestration;
  - source/target room load + target write-authority checks;
  - text history import preserving visible metadata and `authorAccountId`;
  - image history re-materialization under imported target-readable message ownership;
  - exact provenance dedupe and mismatched-provenance conflict handling;
  - retry/resume before cutover;
  - same-origin concurrent transition serialization via a Web Lock keyed by world, with directory authority re-read after acquisition;
  - durable target barrier before directory pointer switch;
  - post-cutover transition completion/finalization;
  - focused real-schema + runtime lifecycle regression coverage.
- Out of scope:
  - cross-device/cross-origin distributed first-write serialization or compare-and-set beyond the same-origin browser transition lock;
  - automatic shared-room A→shared-room B migration;
  - LAN discovery/transport/server orchestration;
  - mutation rights for legacy messages that lack accepted Jazz authorship/owner authority;
  - semantic/content deduplication;
  - preserving source Jazz message CoValue IDs in the target.
- Taste constraints:
  - fail closed on ambiguity;
  - do not silently drop unsupported/unreadable history;
  - do not switch directory authority before target persistence;
  - keep Jazz schema loading behind the existing dynamic import boundary.

## Stop Conditions

- Stop and hand back to the parent if the change would require editing a path outside Allowed Paths.
- Stop if an Exit Criteria command cannot be run in this environment.
- Stop if Goal, Scope, or Exit Criteria are internally contradictory.
- Stop rather than weakening history guarantees if the installed Jazz APIs cannot load source content or create target-readable image/message values.
- Stop rather than claiming cross-context consensus from `getOrCreateUnique()`.

## Falsifier

The direction is wrong if a focused test can show any of these after implementation:

1. directory points at the explicit target before all source messages are durably represented there;
2. retry after a simulated mid-import failure creates a second imported target message for the same source room/message ID;
3. a target provenance collision with different immutable message metadata is silently accepted;
4. an imported image still depends on a source-private image CoValue for readability;
5. an existing `explicit-existing-v1` mapping silently switches to a different explicit room.

The cheapest first proof point is `JazzRuntimeLifecycle.test.ts` with mocked source/target rooms and an injected failure between imported messages and cutover.

## Root Cause Evidence

Not required for task profile `code-change`.

## Workflow Inventory

- Source plan: `plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md`
- Source sprint: `plans/sprints/20260928-1203-local-to-shared-jazz-transition.sprint.md`
- Deferred-goal ledger: `tasks/todos.md`
- Review file: `tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Notes file: `tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md`
- Checks file: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`
- Scope gate: edit only paths listed under `allowed_paths`; update this contract before widening scope.
- Completion gate: run `verify-sprint --prepare-acceptance`, record one typed AcceptanceReceipt under the frozen policy below, then run `verify-sprint`; review Markdown is projection only.

## Change Assessment

```json
{"protocol":1,"oracles":[{"id":"jazz-transition-focused","kind":"deterministic_test","paths":["*"]},{"id":"jazz-transition-runtime-readback","kind":"runtime_readback","paths":["*"]}]}
```

## Acceptance Policy

```json
{"protocol":2,"reviewer":"Codex","source":"codex-review","user_waiver":"allowed"}
```

## Allowed Paths

```yaml
allowed_paths:
  - plans/archive/plan-20260928-1204-implement-resumable-local-to-shared-jazz-transition.md
  - plans/sprints/20260928-1203-local-to-shared-jazz-transition.sprint.md
  - tasks/todos.md
  - tasks/archive/contract-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
  - tasks/archive/review-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
  - tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
  - play/src/front/Chat/Connection/Jazz/schema.ts
  - play/src/front/Chat/Connection/Jazz/JazzSchemas.ts
  - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
  - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts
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
    - play/src/front/Chat/Connection/Jazz/schema.ts
    - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
    - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
    - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts
  artifacts_exist:
    - tasks/archive/notes-20260928-1251-implement-resumable-local-to-shared-jazz-transition.md
```

## Verification Plan

```json
{
  "protocol": 1,
  "checks": [
    {
      "id": "jazz-transition-focused",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Proves local/legacy-to-explicit import, retry/dedupe/conflict behavior, durable cutover, explicit authority boundaries, and connection-level shared-mode behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-transition-runtime-readback",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Uses the installed Jazz runtime to validate account-root migration plus transition/directory provenance schema behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-transition-regression",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Protects existing Jazz message mutation authority, local projection, and unsupported-surface behavior while message schema metadata is extended.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-transition-lint",
      "kind": "command",
      "command": "(cd play && ../node_modules/.bin/eslint src/front/Chat/Connection/Jazz/schema.ts src/front/Chat/Connection/Jazz/JazzSchemas.ts src/front/Chat/Connection/Jazz/JazzRuntime.ts tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts --no-warn-ignored)",
      "cwd": ".",
      "phase": "preflight",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Validates the exact changed Jazz TypeScript and test surfaces.",
      "inputs": { "env": [] }
    },
    {
      "id": "play-typecheck",
      "kind": "command",
      "command": "npm --prefix play run typesafe-i18n && npm --prefix play run typecheck",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Checks the additive Jazz schema and runtime migration protocol against WorkAdventure TypeScript contracts.",
      "inputs": { "env": [] }
    }
  ]
}
```

This is the sole executable verification authority.

## Acceptance Notes (Human Review)

- Functional behavior:
  - existing local/legacy history is imported before explicit shared authority cutover;
  - target messages carry exact source-room/source-message provenance;
  - retry is idempotent for already imported provenance;
  - image history is copied under target-readable imported-message ownership;
  - cutover entry records previous room and transition provenance;
  - explicit shared authority never silently remaps to another explicit room.
- Edge cases:
  - mid-import failure;
  - failure after target persistence but before directory cutover;
  - failure after cutover but before transition completion marking;
  - target provenance collision;
  - different target for an active transition;
  - target read/write denial, including Jazz role handling where `writeOnly` is read+write for ordinary CoValues;
  - empty source history;
  - legacy-public source history.
- Regression risks:
  - additive account-root migration for existing Jazz accounts;
  - message projection/mutation code seeing optional migration fields;
  - dynamic Jazz import boundary;
  - shared-mode rejection/provisioning policy.

## Rollback Point

- Base: `00dfb2e9b66c427ab40218902e59f3d0564132ca`
- Revert strategy: revert only this task's local publication commit. Until cutover, source mapping remains authoritative; after cutover the recorded previous-room/transition provenance preserves the recovery reference.
