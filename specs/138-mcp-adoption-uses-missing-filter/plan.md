# Implementation Plan: The adoption pass asks QC-Link for cases without a source ID (MCP)

**Feature**: `138-mcp-adoption-uses-missing-filter` · **Spec**: [spec.md](./spec.md) — `Approved` 2026-11-12
**Branch**: `feat/138-mcp-adoption-uses-missing-filter` · **Issue**: innago-property-management/qc-link-mcp#70 · **Sibling**: backend #754 (PR #755)

## Constitution check

- [x] Spec is `Approved`, every FR has a mechanically checkable AC
- [x] No database access; the server calls the REST API only
- [x] Access is exactly the user's: the same token reads the same project, no new scope
- [x] A refusal is shown as received; the cap still refuses rather than passing over unchecked cases
- [x] No tool added, removed or renamed; tool descriptions unchanged

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | qc-link-mcp (pair: backend 138) |
| New dependencies | none |
| Requires QC-Link | 2.28 for the narrowed read; older keeps the 134 scan |
| Rollback | revert the PR |

## Architecture

`CONTRACT_FEATURES.caseSourceIdMissingFilter = '2.28'` (falls back, so not listed as unavailable at startup).
`scanForAdoption` adds `hasSourceId: 'false'` to its read when `client.supports(...)`; the paging loop, the cap and the
client-side skip of rows that already have a source ID are unchanged. The refusal text differs by path (FR-3).

## Phases

### Phase 1 — narrow the read
- T1.1 Contract entry, `NEWEST_USED_CONTRACT` 2.28, narrowed read in `scanForAdoption`, unit tests (FR-1, FR-2)
- T1.2 Refusal wording on both paths (FR-3)

## Test strategy

| Gate | Approach |
|---|---|
| unit | request-shape and request-count tests against the stub for 2.28, 2.27 and 2.23; the cap on both paths; a row with a source ID is never written |
| integration | `[~]` the suite needs a QC-Link on 2.28; covered by the live walk |
| bdd | the live scenarios below |
| k6 / e2e | `[~]` no HTTP surface of its own / no UI |
| live | real MCP client over stdio against a local backend on 2.28: a project of 2,203 labelled cases (3 label-only): before = the reported refusal, after = synced and adopted; a read token is not offered the tool |
| deploy | gate 9 is not pursued (owner ruling 2026-11-04) |
