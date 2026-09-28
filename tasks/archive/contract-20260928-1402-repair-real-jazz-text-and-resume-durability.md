> **Archived**: 2026-09-28 14:02
> **Related Plan**: plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
> **Outcome**: Completed
> **Lifecycle**: contract
> **Parent Run ID**: run-20260928-1402
> **Archive Projection V1**: `plans/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md` => `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/notes/20260928-1338-repair-real-jazz-text-and-resume-durability.notes.md` => `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/contracts/20260928-1338-repair-real-jazz-text-and-resume-durability.contract.md` => `tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Archive Projection V1**: `tasks/reviews/20260928-1338-repair-real-jazz-text-and-resume-durability.review.md` => `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`

# Task Contract: repair-real-jazz-text-and-resume-durability

> **Status**: Fulfilled
> **Plan**: plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
> **Task Profile**: code-change
> **Owner**: test
> **Capability ID**: root
> **Last Updated**: 2026-09-28 13:38
> **Review File**: `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
> **Notes File**: `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`

## Why

The completed local-to-shared migration can silently erase visible text because real Jazz `CoPlainText` values are objects while the normalizer and projection accept only primitive values. In addition, same-runtime retry can trust an in-memory directory cutover or completed journal after a failed persistence wait. Both violate the migration contract's readable-history and durability-before-success guarantees.

## Goal

Repair migration correctness so:

- real loaded `CoPlainText` content is extracted with the installed Jazz-supported API and preserved exactly during migration and chat projection;
- unsupported/unloaded text fails closed rather than becoming an empty string;
- provenance comparison uses the same extracted real text and detects mismatches;
- retry after directory persistence rejection reconfirms migrated directory-entry and directory-record persistence before success;
- retry after transition completion persistence rejection reconfirms transition persistence before success;
- existing transition locking, provenance dedupe, authority policy, and legacy mutation boundaries remain intact.

## Scope

- In scope:
  - shared text-extraction helper for primitive fixtures + loaded Jazz text values;
  - strict migration normalization and provenance comparison;
  - chat projection of real Jazz text;
  - already-cut-over directory durability reconfirmation;
  - already-completed transition durability reconfirmation;
  - real Jazz text regression and same-runtime fault-injection retry tests.
- Out of scope:
  - distributed/cross-device locking;
  - shared-room A→B migration;
  - LAN transport;
  - legacy mutation authority changes;
  - rewriting archived acceptance history.
- Taste constraints:
  - reject arbitrary objects with incidental `toString()`;
  - do not silently coerce unavailable collaborative text to `""`;
  - preserve the dynamic Jazz import boundary.

## Stop Conditions

- Stop if an edit outside Allowed Paths becomes necessary.
- Stop rather than weakening the persistence guarantee if installed Jazz values cannot expose a supported sync barrier.
- Stop rather than broadening text coercion to arbitrary objects.

## Falsifier

The repair is wrong if any focused test shows:

1. a real non-empty `CoPlainText` source imports or projects as empty/different text;
2. matching source-room/message provenance with different real text is accepted;
3. a retry after directory sync rejection returns success without a second successful directory sync;
4. a retry after transition sync rejection returns success without a second successful transition sync.

The cheapest proof is a real Jazz `CoPlainText.create("history must survive", { owner })` readback plus the existing runtime fault-injection fixture.

## Workflow Inventory

- Source plan: `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md`
- Source sprint: `plans/sprints/20260928-1337-jazz-migration-correctness-repair.sprint.md`
- Review: `tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
- Notes: `tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md`
- Deferred ledger: `tasks/todos.md`

## Change Assessment

```json
{"protocol":1,"oracles":[{"id":"jazz-repair-focused","kind":"deterministic_test","paths":["*"]},{"id":"jazz-repair-runtime-readback","kind":"runtime_readback","paths":["*"]}]}
```

## Acceptance Policy

```json
{"protocol":2,"reviewer":"Codex","source":"codex-review","user_waiver":"allowed"}
```

## Allowed Paths

```yaml
allowed_paths:
  - plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md
  - plans/sprints/20260928-1337-jazz-migration-correctness-repair.sprint.md
  - tasks/todos.md
  - tasks/archive/contract-20260928-1402-repair-real-jazz-text-and-resume-durability.md
  - tasks/archive/review-20260928-1402-repair-real-jazz-text-and-resume-durability.md
  - tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md
  - play/src/front/Chat/Connection/Jazz/schema.ts
  - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
  - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts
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
    - play/src/front/Chat/Connection/Jazz/schema.ts
    - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
    - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
    - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts
  artifacts_exist:
    - tasks/archive/notes-20260928-1402-repair-real-jazz-text-and-resume-durability.md
```

## Verification Plan

```json
{
  "protocol": 1,
  "checks": [
    {
      "id": "jazz-repair-focused",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Deterministically proves strict migration text handling plus same-runtime directory/journal durability retry behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-repair-runtime-readback",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Uses real installed Jazz account, CoPlainText, message, and room values to prove exact text migration, projection, provenance conflict detection, and idempotent retry.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-repair-regression",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Protects shared-room authority, message mutation, and unsupported-surface behavior.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-repair-lint",
      "kind": "command",
      "command": "(cd play && ../node_modules/.bin/eslint src/front/Chat/Connection/Jazz/schema.ts src/front/Chat/Connection/Jazz/JazzRuntime.ts tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts tests/front/Chat/Connection/Jazz/JazzUnsupportedSurface.test.ts --no-warn-ignored)",
      "cwd": ".",
      "phase": "preflight",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Checks the exact changed Jazz implementation/test surface.",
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
      "necessity": "Checks collaborative text/durability changes against Play TypeScript contracts in a fresh worktree.",
      "inputs": { "env": [] }
    }
  ]
}
```

This is the sole executable verification authority.

## Acceptance Notes (Human Review)

- Confirm exact real `CoPlainText` source text survives migration and projection.
- Confirm unsupported collaborative text fails before cutover.
- Confirm same-runtime retry after each injected sync failure re-runs the failed barrier.
- Confirm no new claim of cross-device consensus.

## Rollback Point

- Base: `65f0a63c0`
- Revert strategy: revert only the repair publication commit.
