# Implementation Plan: MCP Automation Links, Coverage and Status-vs-Link Warnings

**Feature**: `136-mcp-automation-links` · **Spec**: [spec.md](./spec.md) — `Approved` 0.2.0 (owner ruling 2026-11-11, in session)
**Branch**: `feat/136-mcp-automation-links` · **Issue**: innago-property-management/qc-link-mcp#62

## Constitution check

- [x] Spec is `Approved`, every FR has a mechanically checkable AC
- [x] Tenant isolation: no query of ours; QC-Link scopes each call to the caller's company and project; a case in another company is a 404 shown as received
- [x] Roles: Viewer reads, Tester adds / removes / verifies (backend 112). The tools show QC-Link's refusal; offering the write tools only to a read-write token is a convenience, not the control
- [x] No database access of any kind is introduced
- [x] No import across the repo boundary into `qc-link-frontend`
- [x] Gate applicability decided per task, with a reason for every `[~]`

No violations. One consequence of D-1/D-3 is recorded under Complexity Tracking.

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | mcp only. The backend needs no change (T-1); `BRD-INTEG-2` 1.3.2 (backend repo) must record the second delete exception — **owed, not editable from here** |
| New dependencies | none |
| New QC-Link API endpoints required | no — the routes exist (backend 112 / 113, contract 2.25) |
| Feature flag | none; the write tools are offered only to a read-write token |
| Rollback | revert the branch; nothing is stored here, no QC-Link data shape changes |

## Architecture

tool → client → mapper (Constitution VII); no tool builds a URL beyond a path.

- `src/tools/automationSupport.ts` (new): the case-id rule (one constant, T-3), the registered-repository and link loaders, the link view, the `automationLinks` argument schema, the status-vs-link warnings (FR-7, warn only), and `ensureLinks` — the one place a link is checked and made, shared by `link_automation`, `create_test_case`, `update_test_case` and `sync_test_cases`.
- `src/tools/automationLinks.ts` (new): `list_automation_links` (read), `link_automation`, `unlink_automation`, `verify_automation_links` (write).
- `src/client/QcLinkWriteClient.ts`: `delete` accepts exactly two shapes — one shared step group (135) and one automation link of one case (136 FR-3); every other path is refused locally.
- `src/tools/testCaseWrites.ts`: `automationLinks` on create and update. `src/tools/syncTestCases.ts`: `automationLinks` on each case, applied **after** the existing sync flow settles (a post-pass), so the existing paths are untouched (AC-6.7).
- Registries: `TOOL_REGISTRY` +1 (cap 16→17, 106 AC-9.1 amended), `WRITE_TOOL_REGISTRY` +3.

Duplicate POST of a link is a **409** in QC-Link (not an upsert), so idempotency (AC-2.2, AC-6.6) is a read of the case's links before writing.

## Phases

### Phase 1 — Foundations
**Goal**: the shared rules exist and are tested: the id rule, the loaders, the warnings, and the narrow delete boundary.
**Tasks**: T1.1 `automationSupport.ts`; T1.2 the write client's second delete path.
**Gates**: build, lint, unit.

### Phase 2 — The tools
**Goal**: the four tools exist, are registered, and refuse as the spec says.
**Tasks**: T2.1 `list_automation_links` (cap 17); T2.2 `link_automation`; T2.3 `unlink_automation`; T2.4 `verify_automation_links`.
**Gates**: build, lint, unit.

### Phase 3 — Links travel with cases
**Goal**: a case write can name its links; no case is lost to a link.
**Tasks**: T3.1 create / update; T3.2 sync (post-pass and preview).

### Phase 4 — Docs and gates
**Tasks**: T4.1 README, CLAUDE.md, the 106 / 128 amendments, tool-count tests; T4.2 the full local gate run.
**Live walk** (`live`, Principle V): owed to the main session — this implementation run does not write to dev.

## Complexity Tracking

| Item | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| The write-tool cap rises 15→17 (`MAX_WRITE_TOOLS`) | D-1 and FR-2/FR-5 add three write tools (NFR-3: exactly three), and 14 + 3 = 17 | Folding verify or unlink into `link_automation` would hide a state change and a deletion behind a name that says neither |
| Resolving a synced case's QC-Link id costs one lookup per case that names links | A link is created under a case id (a uuid); a sync row carries the source id and key, not the id | Scanning the whole project is a thousand-row read for a 3-case call. NFR-1 is amended in the change log (0.2.1) to say so |
