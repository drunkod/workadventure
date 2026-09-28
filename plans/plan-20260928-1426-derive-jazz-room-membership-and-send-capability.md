# Plan: derive Jazz room membership and send capability

> **Status**: Approved
> **Created**: 20260928-1426
> **Slug**: derive-jazz-room-membership-and-send-capability
> **Planning Source**: repo-harness-sprint
> **Orchestration Kind**: sprint-task
> **Source Ref**: sprint:plans/sprints/20260928-1425-shared-jazz-authorization-surface.sprint.md#derive-jazz-room-membership-and-send-capability
> **Artifact Level**: work-package
> **Promotion Reason**: worktree_boundary
> **Verification Boundary**: real Jazz role readback, Jazz chat-room mutation/capability tests, changed-file lint, scoped Svelte compiler checks, and Play typecheck.
> **Rollback Surface**: revert the single authorization-surface publication commit.
> **Spec**: `docs/spec.md`
> **Research**: `docs/researches/20260920-local-first-jazz-audit.md` Stage 4/5 boundary
> **Task Contract**: `tasks/contracts/20260928-1426-derive-jazz-room-membership-and-send-capability.contract.md`
> **Task Review**: `tasks/reviews/20260928-1426-derive-jazz-room-membership-and-send-capability.review.md`
> **Implementation Notes**: `tasks/notes/20260928-1426-derive-jazz-room-membership-and-send-capability.notes.md`

## Agentic Routing

- Selected route: isolated contract implementation after codegraph/API inspection.
- P1 map: `JazzChatRoomMember.ts` hard-codes every current Jazz user to `join + ADMIN`; `JazzChatRoom.ts` exposes that synthetic state regardless of actual room owner role.
- P2 trace: `JazzRuntime.assertRoomWritable()` already uses direct account ownership or group `getRoleOf(accountId)`, so UI/presentation and mutation authority can disagree.
- P3 decision: add one runtime access snapshot from the same authority semantics, project it into current-user membership/permission/send capability, and make the common composer honor an optional room capability.

## Decisions

1. Runtime remains the source of mutation authority. UI capability is advisory/fail-early only.
2. Export a typed `JazzRoomAccess` snapshot from `JazzRuntime`:
   - direct active-account owner => role `admin`, member=true, canSend=true;
   - owner group effective role from `getRoleOf(activeAccountId)`;
   - `admin|manager|writer|writeOnly` => canSend=true;
   - `reader|undefined/unknown` => canSend=false;
   - any recognized Jazz role => member=true; no role => member=false.
3. `JazzChatRoomMember` maps Jazz role to existing chat presentation:
   - `admin -> ADMIN`;
   - `manager -> MODERATOR`;
   - `writer|writeOnly|reader|undefined -> USER`.
4. `JazzChatRoom` owns a writable `canSendMessages` store and a writable current-member model. Each loaded-room subscription refreshes access before message projection.
5. Extend `ChatRoom` with optional `canSendMessages?: Readable<boolean>`. Non-Jazz rooms are unchanged and default-enabled in the composer.
6. `RoomTimeline.svelte` combines existing connection retry disablement with optional room send capability.
7. `MessageInputBar.svelte` must honor its existing `disabled` prop for keyboard send, button send, and file/application dispatch, not only the contenteditable input.
8. Jazz `sendMessage` returns without dispatch when `canSendMessages` is false; `sendFiles` rejects. A stale true capability can still race ACL revocation, so runtime `assertRoomWritable()` remains final.
9. Invitations/moderation stay false/rejected. This Sprint does not mutate room membership.

## File Changes

| File | Action | Description |
|---|---|---|
| `play/src/front/Chat/Connection/ChatConnection.ts` | Edit | Add optional room send capability. |
| `play/src/front/Chat/Connection/Jazz/JazzRuntime.ts` | Edit | Add canonical current-room access derivation and reuse in writable assertion where practical. |
| `play/src/front/Chat/Connection/Jazz/JazzChatRoomMember.ts` | Edit | Writable real-role member projection helper. |
| `play/src/front/Chat/Connection/Jazz/JazzChatRoom.ts` | Edit | Sync real role/membership/send capability; fail early on sends. |
| `play/src/front/Chat/Components/Room/RoomTimeline.svelte` | Edit | Disable composer on optional room capability. |
| `play/src/front/Chat/Components/Room/MessageInputBar.svelte` | Edit | Honor disabled on all send paths/button. |
| `play/tests/front/Chat/Connection/Jazz/JazzIdentityDirectory.test.ts` | Edit | Real Jazz account/group role access proof. |
| `play/tests/front/Chat/Connection/Jazz/JazzChatRoomLocalMutation.test.ts` | Edit | Adapter projection/send-capability regressions. |
| workflow artifacts | Edit | Exact task state/evidence only. |

## Failure/Resume Rules

- Unknown owner shape or absent role never becomes admin and never enables sends.
- A reader may keep reading/rendering loaded history but cannot send.
- A write-capable cached role is not a security bypass: runtime authorization is re-evaluated at send time.
- Existing message-level edit/delete checks remain independent of room send capability.
- No new ACL mutation is performed on room load.

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---:|---:|---|
| UI role drifts from runtime write semantics | Medium | High | Use one runtime access derivation and reuse it from `assertRoomWritable`. |
| Generic ChatRoom change breaks Matrix/proximity | Low | High | Optional capability; default enabled when absent; run existing focused tests/typecheck. |
| Disabled composer still dispatches via old message/button state | Medium | Medium | Guard keyboard and programmatic send paths plus send button. |
| ACL changes after projection | Medium | Medium | Runtime remains final authority; refresh snapshot on every room subscription callback. |

## Promotion Gate

- **Merge/PR unit**: truthful Jazz current-user room authorization + composer gating only.
- **Rollback surface**: revert the single authorization publication commit.
- **Verification boundary**: exact contract checks below.
- **Review/acceptance boundary**: fresh Codex semantic review against the exact verified subject.
- **High-risk surface**: room write authority and shared-room UX.
- **Why not checklist row**: changes cross runtime ACL interpretation, adapter membership projection, and shared composer behavior.

## Evidence Contract

- **State/progress path**: this plan, Sprint row, task contract/review/notes, exact verification evidence, and run snapshots.
- **Verification evidence**: canonical Verification Plan in the task contract is the only executable authority.
- **Evaluator rubric**: no synthetic admin, correct role mapping, reader composer disabled, writer/account-owner enabled, runtime still denies unauthorized sends.
- **Stop condition**: exact verification and semantic acceptance pass, then transactional local integration succeeds.
- **Rollback surface**: revert publication commit; no remote push.

## Task Breakdown

- [ ] Add canonical runtime room-access derivation.
- [ ] Project real membership/permission/send capability into JazzChatRoom.
- [ ] Make common composer honor optional room send capability and existing disabled prop.
- [ ] Add real Jazz role and adapter regression coverage.
- [ ] Run exact verification, semantic acceptance, and local integration.
