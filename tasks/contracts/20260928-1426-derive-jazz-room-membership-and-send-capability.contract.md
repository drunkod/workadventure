# Task Contract: derive-jazz-room-membership-and-send-capability

> **Status**: Active
> **Plan**: plans/plan-20260928-1426-derive-jazz-room-membership-and-send-capability.md
> **Task Profile**: code-change
> **Owner**: test
> **Capability ID**: root
> **Last Updated**: 2026-09-28 14:28
> **Review File**: `tasks/reviews/20260928-1426-derive-jazz-room-membership-and-send-capability.review.md`
> **Notes File**: `tasks/notes/20260928-1426-derive-jazz-room-membership-and-send-capability.notes.md`

## Why

Shared Jazz transport must not be layered on top of synthetic authorization. The runtime already enforces real room-owner/group write roles, while the Jazz adapter presents the current user as an unconditional joined admin and leaves the composer enabled for read-only rooms. That mismatch is misleading now and unsafe as a basis for LAN synchronization.

## Goal

Make the current Jazz room authorization surface truthful and fail-closed:

- derive current-room membership/write capability from the same direct-owner/group-role semantics used by runtime mutations;
- project that role into `JazzChatRoom.myMembership`, the current member permission level, and a room-level send capability;
- disable all composer send paths when the room capability is false;
- preserve runtime authorization as the final check under stale/racing ACL state;
- leave invitations, ACL mutation, moderation, member discovery, and LAN transport out of scope.

## Scope

- In scope:
  - typed Jazz room access snapshot;
  - direct account owner and Jazz group role mapping;
  - truthful current-user membership/permission projection;
  - optional generic `ChatRoom.canSendMessages` capability;
  - composer disablement/guards;
  - real Jazz role tests and adapter regressions.
- Out of scope:
  - `Group.addMember/removeMember`;
  - invitation/member provisioning UX;
  - peer discovery/sync server/TLS/deployment;
  - cross-device first-write reconciliation;
  - direct rooms/moderation;
  - changing message edit/delete authority.
- Taste constraints:
  - runtime authority remains authoritative;
  - no public/everyone ACL changes;
  - no Matrix/proximity redesign;
  - optional capability defaults to enabled for non-Jazz rooms.

## Stop Conditions

- Stop if implementation requires ACL mutation or a membership provisioning protocol.
- Stop if a change outside Allowed Paths is required.
- Stop rather than weakening `JazzRuntime.assertRoomWritable()`.
- Stop rather than making Matrix/proximity behavior depend on Jazz types.

## Falsifier

This direction is wrong if the same loaded Jazz room can be classified write-capable by the new access snapshot while `assertRoomWritable()` rejects the active account under unchanged state, or vice versa. The cheapest proof is a focused test over direct account ownership plus real Jazz group `reader` and `writer` roles.

## Workflow Inventory

- Source plan: `plans/plan-20260928-1426-derive-jazz-room-membership-and-send-capability.md`
- Source sprint: `plans/sprints/20260928-1425-shared-jazz-authorization-surface.sprint.md`
- Deferred-goal ledger: `tasks/todos.md`
- Review: `tasks/reviews/20260928-1426-derive-jazz-room-membership-and-send-capability.review.md`
- Notes: `tasks/notes/20260928-1426-derive-jazz-room-membership-and-send-capability.notes.md`
- Checks: `.ai/harness/checks/latest.json`
- Run snapshots: `.ai/harness/runs/`

## Change Assessment

```json
{"protocol":1,"oracles":[{"id":"jazz-room-authorization-focused","kind":"deterministic_test","paths":["*"]},{"id":"jazz-room-role-readback","kind":"runtime_readback","paths":["*"]}]}
```

## Acceptance Policy

```json
{"protocol":2,"reviewer":"Codex","source":"codex-review","user_waiver":"allowed"}
```

## Allowed Paths

```yaml
allowed_paths:
  - plans/plan-20260928-1426-derive-jazz-room-membership-and-send-capability.md
  - plans/sprints/20260928-1425-shared-jazz-authorization-surface.sprint.md
  - tasks/todos.md
  - tasks/contracts/20260928-1426-derive-jazz-room-membership-and-send-capability.contract.md
  - tasks/reviews/20260928-1426-derive-jazz-room-membership-and-send-capability.review.md
  - tasks/notes/20260928-1426-derive-jazz-room-membership-and-send-capability.notes.md
  - play/src/front/Chat/Connection/ChatConnection.ts
  - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
  - play/src/front/Chat/Connection/Jazz/JazzChatRoom.ts
  - play/src/front/Chat/Connection/Jazz/JazzChatRoomMember.ts
  - play/src/front/Chat/Components/Room/RoomTimeline.svelte
  - play/src/front/Chat/Components/Room/MessageInputBar.svelte
  - play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts
  - play/tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts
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
    - play/src/front/Chat/Connection/ChatConnection.ts
    - play/src/front/Chat/Connection/Jazz/JazzRuntime.ts
    - play/src/front/Chat/Connection/Jazz/JazzChatRoom.ts
    - play/src/front/Chat/Connection/Jazz/JazzChatRoomMember.ts
    - play/src/front/Chat/Components/Room/RoomTimeline.svelte
    - play/src/front/Chat/Components/Room/MessageInputBar.svelte
  artifacts_exist:
    - tasks/notes/20260928-1426-derive-jazz-room-membership-and-send-capability.notes.md
```

## Verification Plan

```json
{
  "protocol": 1,
  "checks": [
    {
      "id": "jazz-room-authorization-focused",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Proves adapter membership/send capability and preserves runtime/connection authorization regressions.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-room-role-readback",
      "kind": "command",
      "command": "npm --prefix play test -- --run tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Uses real installed Jazz account/group/room values to prove direct-owner, reader, and writer role classification.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-authorization-lint",
      "kind": "command",
      "command": "(cd play && ../node_modules/.bin/eslint src/front/Chat/Connection/ChatConnection.ts src/front/Chat/Connection/Jazz/JazzRuntime.ts src/front/Chat/Connection/Jazz/JazzChatRoom.ts src/front/Chat/Connection/Jazz/JazzChatRoomMember.ts src/front/Chat/Components/Room/RoomTimeline.svelte src/front/Chat/Components/Room/MessageInputBar.svelte tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzRuntimeLocalMutation.test.ts tests/front/Chat/Connection/Jazz/JazzChatConnectionLifecycle.test.ts --no-warn-ignored)",
      "cwd": ".",
      "phase": "preflight",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Checks the exact TypeScript/Svelte/test surface changed by this authorization slice.",
      "inputs": { "env": [] }
    },
    {
      "id": "jazz-authorization-svelte",
      "kind": "command",
      "command": "(cd play && node --input-type=module -e 'import fs from \"node:fs/promises\"; import { compile, preprocess } from \"svelte/compiler\"; import { vitePreprocess } from \"@sveltejs/vite-plugin-svelte\"; for (const filename of [\"src/front/Chat/Components/Room/RoomTimeline.svelte\",\"src/front/Chat/Components/Room/MessageInputBar.svelte\"]) { const source=await fs.readFile(filename,\"utf8\"); const processed=await preprocess(source,vitePreprocess(),{filename}); compile(processed.code,{filename,generate:false}); console.log(filename+\" scoped compile: PASS\"); }')",
      "cwd": ".",
      "phase": "verification",
      "cost": "normal",
      "evidence_policy": "current_exact",
      "necessity": "Validates the two changed Svelte components without relying on unrelated repository-wide Svelte baseline failures.",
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
      "necessity": "Checks the optional ChatRoom capability and Jazz access types against the full Play TypeScript graph.",
      "inputs": { "env": [] }
    }
  ]
}
```

This is the sole executable verification authority.

## Acceptance Notes (Human Review)

- Confirm no synthetic Jazz ADMIN remains.
- Confirm reader capability disables composer and direct adapter dispatch while runtime denial still holds.
- Confirm writer/account-owner enables send capability.
- Confirm invitations/moderation and ACL mutation remain unsupported.
- Confirm no LAN transport or membership provisioning was introduced.

## Rollback Point

- Base: `4c22d0f31`
- Revert strategy: revert the single authorization publication commit.
