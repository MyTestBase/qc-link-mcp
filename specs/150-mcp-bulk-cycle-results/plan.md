# Implementation Plan: Bulk cycle cases and bulk results at scale in the MCP

**Feature**: `150-mcp-bulk-cycle-results` · **Spec**: [spec.md](./spec.md) — `Review` 0.2.0
**Branch**: `feat/150-mcp-bulk-cycle-results` · **Issue**: innago-property-management/qc-link-mcp#79 (created by /qc-issue) · **Sibling**: backend 150 (many-keys lookup, to be specced)

## Constitution check

- [x] Spec is `Approved`; every FR has checkable ACs
- [x] Tenant isolation: no new query here; QC-Link scopes by company and answers 404 for a cross-company id, which the tools surface
- [x] Roles: Viewer to read cases, Tester to change a cycle or record results (already required by QC-Link); refusals are returned by name
- [x] No database access
- [x] No import across the repo boundary
- [ ] Gate applicability decided per task (see tasks.md)

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | mcp (all FRs); backend (FR-1 lookup only) |
| New dependencies | none |
| New QC-Link API endpoints required | yes for FR-1 only (many-keys lookup, see `contracts/many-keys-lookup.md`); the backend half lands first. FR-2..FR-4 need none |
| Feature flag | contract gate: a new `CONTRACT_FEATURES` entry for the lookup; `NEWEST_USED_CONTRACT` rises with it |
| Rollback | revert the MCP release; older servers never saw a new route. Calls that use none of the new inputs behave as before |

## Architecture

tool → client → mapper, unchanged. Files:
- `src/tools/cycleCaseWrites.ts`: `resolveCaseKeys` uses the many-keys lookup when `client.supports('testCaseKeysBatch')`, else the per-key path; `update_test_cycle_cases` gains a `select` argument (folderId, label, sourceId or prefix, sourceRepo, status, priority, search, customProperty) resolved through the same filters as `list_test_cases`, with `confirmAddCount` plus a fingerprint of the previewed set, re-read just before the write, a 1,000 ceiling, and the existing closed-cycle and drop safeguards.
- `src/tools/resultWrites.ts`: `MAX_RESULTS_PER_CALL` becomes the per-request chunk size; the tool takes up to 2,000 results (refused above), reads the cycle once, sends chunks in order, stops at the first failed chunk, reads the cycle once after, merges outcomes by original index.
- `src/tools/cycleBulkStatus.ts` (new): `set_cycle_results_by_filter`, a write tool: lists the cycle's executions, filters them (folder, current status, assignee), previews, then calls the existing bulk-update route with `executionIds`, `status`, `notes`. Skips recorded cases unless `includeRecorded`. Refuses a closed cycle locally and surfaces the backend's refusal of automated rows.
- `src/client/version.ts`: the new contract feature entry. `src/tools/writeRegistry.ts`: one more write tool (cap raised 17 to 18, as earlier features did).

Tool descriptions are part of the contract (hard rule 9) and are reviewed with the code.

## Phases

### Phase 1 — Result recording at scale (MCP only)
**Goal**: 450 results record in one user-side call with a merged outcome and honest partial reporting.
**Requirements**: FR-3, NFR-1 (results), NFR-2

### Phase 2 — Add by selection (MCP only)
**Goal**: cases are added to an open cycle by filter, previewed and confirmed by count.
**Requirements**: FR-2, NFR-2

### Phase 3 — Bulk status by filter (MCP only)
**Goal**: one status applied to a filtered set of an open cycle after a count-confirmed preview.
**Requirements**: FR-4, NFR-2

### Phase 4 — Many-keys lookup (waits for the backend half)
**Goal**: 100 keys resolve in one request on a supporting server; older servers unchanged.
**Requirements**: FR-1, NFR-1 (keys)

## Test strategy

| Gate | Approach |
|---|---|
| unit | fake client: request counts, chunk failure at each position, preview vs confirm, closed cycle, read token, contract gate on and off; titles cite FR |
| integration (API) | tools against a real QC-Link: 450-result record, selection add, bulk status, role refusal |
| bdd | the three primary-flow scenarios in `manual_tests_bdd.md` |
| k6 | `[~]` no HTTP surface of its own |
| e2e | `[~]` always, no UI |
| live | through a real MCP client against a local QC-Link: each tool plus one negative path (read token or closed cycle) |
| deploy | `[!]` gate 9 not pursued for this server (owner ruling 2026-11-04); the clean-clone install smoke is the evidence |

## Complexity tracking

None.

## Deferred / descoped

| Item | Requirement | Reason | Decided by |
|---|---|---|---|
| Import from CI/Playwright reports | none | later feature | owner, spec §2 |
