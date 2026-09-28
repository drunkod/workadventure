# Sprint: Jazz migration correctness repair

> **Status**: Approved
> **Slug**: jazz-migration-correctness-repair
> **Created**: 2026-09-28 13:37
> **Updated**: 2026-09-28 14:02
> **Source PRD**: follow-up defect review of the completed local-to-shared Jazz transition
> **Source Spec**: `docs/spec.md`
> **Backlog Schema**: 2
> **Goal Mode**: incremental

Repair two correctness gaps in the completed local-to-shared Jazz migration without
rewriting or reopening prior acceptance history.

## PRD

### Problem

- Real Jazz message text is a loaded `CoPlainText` object. The migration currently applies a primitive-only string coercion and can import non-empty source history as empty text.
- The same primitive-only projection helper can render real Jazz text as empty in chat projection.
- The resume path can observe an in-memory explicit directory cutover after a failed directory persistence wait and then complete/return without reconfirming the directory barrier.
- The completion path can observe `state = completed` in memory after a failed transition persistence wait and return without reconfirming transition durability.

### Success Criteria

- Migration extracts real loaded `CoPlainText` through the installed Jazz-supported text API and preserves non-empty text byte-for-byte.
- Migration rejects unsupported/unavailable text values instead of silently substituting empty content.
- Provenance comparison uses the same real-text extraction and conflicts when matching provenance carries different actual text.
- Chat projection renders real loaded `CoPlainText` content correctly while retaining existing primitive-test compatibility.
- Already-explicit resume reconfirms migrated directory-entry and directory-record persistence before transition completion/success.
- Already-completed transition handling reconfirms transition persistence instead of trusting in-memory state.
- Fault injection proves retry in the same runtime re-establishes failed directory and transition durability barriers.
- A real Jazz schema/runtime regression proves text survives migration and retry does not duplicate it.

### Non-goals

- New migration features, LAN transport, shared-to-shared migration, or distributed cross-device locking.
- Rewriting prior archived acceptance receipts.
- Changing legacy-message mutation authority.

## Architecture Notes

### Strategy

1. Add one shared text extraction helper for primitive test values plus loaded Jazz text values exposing the supported `toString()` API.
2. Make migration normalization strict: missing/unsupported/unloaded text is typed `unavailable` or `conflict`, never `""`.
3. Use the same extraction helper in migration provenance comparison and chat projection.
4. Add explicit persistence-reconfirmation helpers for migrated directory authority and transition completion.
5. Re-run those barriers on already-cut-over/already-completed resume paths.
6. Add real Jazz text migration coverage and same-runtime persistence-failure retry tests.

### Risks

- Generic object `toString()` must not be accepted as Jazz text; guard for a loaded Jazz value shape before calling it.
- Reconfirming durability must not mutate authority or create a second directory entry.
- Fault-injection tests must model `set()` mutating in-memory state before `waitForSync()` rejects.

## Backlog

| # | ID | Status | Task | Mode | Acceptance | Plan |
|---|----|--------|------|------|------------|------|
| 1 | 30a83d53f99a56e135ce9860cef69e45f50371160651e329d66ba71abb22e6a8 | [x] | repair-real-jazz-text-and-resume-durability | contract | Real loaded `CoPlainText` survives local-to-shared migration and chat projection exactly; unsupported text fails closed; provenance detects different real text; same-runtime retries after directory or transition persistence rejection reconfirm the failed barrier before success; real-Jazz/fault-injection regressions, changed-file lint, and Play typecheck pass. | `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md` |

## Execution Log

| When | Task | Plan | Result |
|------|------|------|--------|
| 2026-09-28 14:02 | repair-real-jazz-text-and-resume-durability | `plans/archive/plan-20260928-1338-repair-real-jazz-text-and-resume-durability.md` | done |
