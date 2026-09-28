# Sprint: Shared Jazz authorization surface

> **Status**: Approved
> **Slug**: shared-jazz-authorization-surface
> **Created**: 2026-09-28 14:25
> **Updated**: 2026-09-28 14:27
> **Source PRD**: `docs/researches/20260920-local-first-jazz-audit.md` Stage 4
> **Source Spec**: `docs/spec.md`
> **Backlog Schema**: 2
> **Goal Mode**: incremental

Finish the current-user authorization surface required before qualified LAN sync. The
runtime already enforces Jazz owner-group write roles, but the Jazz room adapter still
presents the current user as an unconditional joined admin and the message composer
does not reflect read-only room authority.

## PRD

### Problem

- `JazzChatRoomMember` hard-codes `membership=join` and `permissionLevel=ADMIN`.
- `JazzRuntime.assertRoomWritable()` uses the real room owner/account/group role, so presentation and runtime authority can disagree.
- A reader can be shown an enabled composer even though every send will fail at the runtime boundary.
- LAN/shared synchronization must not be layered on top of synthetic membership state.

### Users

- Users entering an explicitly authorized shared Jazz world room.
- Maintainers preparing Stage 5 LAN sync without weakening Jazz ACLs.

### Success Criteria

- Current Jazz room access is derived from the loaded room owner: direct account ownership is write/admin authority; group roles are read through Jazz `getRoleOf(accountId)`.
- Jazz roles map deterministically to chat presentation: `admin -> ADMIN`, `manager -> MODERATOR`, `writer/writeOnly/reader -> USER`; an unavailable role never becomes synthetic ADMIN.
- Jazz room `myMembership` and current-member permission level reflect the derived role instead of hard-coded admin state.
- A room-level `canSendMessages` capability is false for `reader`/no-role and true only for account owner, admin, manager, writer, or writeOnly.
- The normal room timeline disables the composer for a room whose `canSendMessages` is false while preserving existing global retry/proximity behavior.
- Jazz text/file sends fail early when the cached capability is false, while `JazzRuntime` remains the final authority if ACL changes race the UI.
- Real Jazz tests cover writer and reader owner-group roles and direct account ownership.
- Existing message edit/delete authority, moderation/invite unsupported behavior, Matrix behavior, and proximity behavior remain unchanged.

### Acceptance Scenarios

- A real Jazz room owned by a group where the active account is `writer` reports joined USER membership and an enabled send capability.
- A real Jazz room where the active account is `reader` loads and renders history but reports joined USER membership with send capability disabled; direct runtime send is still denied.
- A local account-owned room reports joined ADMIN membership and send capability enabled.
- No role/unsupported owner shape fails closed rather than projecting ADMIN.
- Matrix and proximity chat continue to render/send because room capability is optional/default-enabled outside Jazz.

### Non-goals

- Adding/removing Jazz group members.
- Invitations, membership provisioning, kick/ban/moderation, or user discovery.
- LAN peer discovery/server packaging, trusted LAN TLS, or peer outage/restart testing.
- Cross-device first-write reconciliation.
- Direct/private-room support.
- Changing message-author mutation authority.

## Architecture Notes

### Capabilities Touched

- `play/src/front/Chat/Connection/ChatConnection.ts`: optional room send capability contract.
- `play/src/front/Chat/Connection/Jazz/JazzRuntime.ts`: one canonical room-access derivation helper.
- `play/src/front/Chat/Connection/Jazz/JazzChatRoom.ts` and `JazzChatRoomMember.ts`: real current-user membership/permission projection.
- `play/src/front/Chat/Components/Room/RoomTimeline.svelte` / `MessageInputBar.svelte`: capability-aware composer disablement.
- Focused Jazz + UI compiler/tests only.

### Dependency Order

1. Derive a typed current-room access snapshot from real Jazz owner semantics.
2. Project that snapshot into Jazz membership/permission/send-capability stores.
3. Honor the capability in the common composer without changing non-Jazz rooms.
4. Prove real group roles and existing provider regressions.
5. Only after this Sprint may a later Sprint introduce LAN sync transport/membership provisioning.

### Risks

- Treating `reader` as writable would bypass the intended ACL UX; runtime tests must prove denial.
- Treating `writeOnly` as unreadable membership would conflate content visibility with write capability; preserve Jazz role semantics and only expose the send boolean here.
- Capability state can become stale if ACL changes live; runtime authorization remains authoritative, and live ACL subscription is deferred unless the loaded room update already refreshes owner role.
- Extending the generic room contract must not require Matrix/proximity rewrites; use an optional capability with default-enabled behavior.

## Backlog

| # | ID | Status | Task | Mode | Acceptance | Plan |
|---|----|--------|------|------|------------|------|
| 1 | 31af7d354cf9bb30243823aa9dc37bd76781d1b2024fa131c0c0ec0720202ded | [ ] | derive-jazz-room-membership-and-send-capability | contract | Real Jazz owner/account/group roles drive current-user membership, permission level, and send capability; readers cannot send through the composer or Jazz adapter; writers/account owners can; runtime authority remains fail-closed; real-Jazz role tests, focused UI/Jazz regressions, lint, scoped Svelte check, and Play typecheck pass. | (pending) |

## Execution Log

| When | Task | Plan | Result |
|------|------|------|--------|
