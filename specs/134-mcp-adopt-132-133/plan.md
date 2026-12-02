# Plan: MCP adopts backend 132 and 133 — use what QC-Link now does itself

**Feature**: `134-mcp-adopt-132-133` · **Spec**: [spec.md](./spec.md) (Approved, 0.1.2) · **Issue**: innago-property-management/qc-link-mcp#50 · **Sibling**: backend 132 (`../qc-link-backend/specs/132-case-sync-api-gaps/spec.md`), 133 (`../qc-link-backend/specs/133-case-sync-bulk-api/spec.md`, issue backend#720)

## Architecture

No new tool, layer or dependency, and no backend change. Each existing tool asks `client.supports(<feature>)`
and takes a new path only when QC-Link's contract is new enough; otherwise the code that exists today runs.

```
version.ts   CONTRACT_FEATURES += caseLinkResults, caseCustomPropertiesPatch, caseIssues (2.23)
                                  caseSourceId, caseCustomPropertyFilter, caseSync (2.24)   NEWEST_USED_CONTRACT = 2.24
link_*       ≥2.23: POST link|unlink ─► read linked/unlinked/skipped from the answer          (<2.23: POST ─► re-read)
update       ≥2.23: PUT {customPropertiesPatch}            ≥2.24: PUT {sourceRepo, sourceId, labels incl. source:<id>}
get_test_case ≥2.23: issues from the case                  ≥2.24: by sourceId via GET ?sourceId=
list_test_cases ≥2.24: GET ?sourceId|sourceIdPrefix|sourceRepo|customProperty[name]=…        (<2.24: labels scan; new inputs refused)
create       ≥2.24: POST {sourceRepo, sourceId, labels incl. source:<id>}; 409 SOURCE_ID_EXISTS ─► "already exists"
sync_test_cases ≥2.24: [adoption pass, once per project per process] ─► dryRun (always) ─► [preview if >50 writes] ─► POST …/sync (≤200 per call); labels sent only when named, source:<id> added to cases the dry run found new (spec 0.1.2)
                <2.24: today's per-case path, ≤100
```

- **Gate entries** live in `src/client/version.ts` (`CONTRACT_FEATURES`, `FEATURE_LABELS`); the startup
  "unavailable" list excludes the new entries (they fall back; TD-16), as it already excludes `tokenIntrospection`.
- **Test doubles**: `tests/support/fakeClient.ts` and `fakeWriteClient.ts` default their contract to
  `NEWEST_USED_CONTRACT`. Bumping it to 2.24 would send every existing test down the new path, so T1.1 gives
  them an explicit default of `2.22`; new tests pass `2.23` / `2.24` explicitly. No existing test file is edited.
- **Source repository**: `QC_LINK_SOURCE_REPO` is read once in `src/config.ts` beside the other variables and
  handed to the case tools; default `innago-functional-cases`; blank → default.
- **Sync**: `src/tools/syncTestCases.ts` gains a server-side branch next to the existing one. It builds one
  request per ≤200 cases, uses `dryRun: true` for the preview (>50 writes still needs `confirmWrites`), and maps
  QC-Link's `results[]` into the answer shape the tool already returns plus the failure codes in words.
- **Adoption pass** (`caseSupport.ts`): bounded read of `labels=source:` (20×100); rows with null `sourceId`
  updated through the same update call with `sourceRepo`/`sourceId`; memoised per project in a process-local map.
  A preview reports the count it would adopt and writes nothing. Cap hit with unchecked cases → refusal.
- **Request budget** (NFR-1): 200 new cases = 1 adoption read + 1 sync = 2 requests (3 allowed); the repeat = 1.

## Phases

1. **Contract gates** — T1.1 `version.ts` entries, labels, tests; test doubles pinned to 2.22. (NFR-2)
2. **2.23** — T2.1 link results (FR-1); T2.2 `customPropertiesPatch` (FR-2); T2.3 issues on a case and `testCaseId` read-back (FR-3).
3. **2.24 reads and writes** — T3.1 list/get by source ID, prefix, repo and the `customProperty` filter (FR-4); T3.2 native source ID on create/update plus the label, `QC_LINK_SOURCE_REPO` (FR-5).
4. **Sync** — T4.1 the sync endpoint with `dryRun` preview and outcome mapping (FR-6, NFR-1); T4.2 the adoption pass (FR-7).
5. **Docs and verification** — T5.1 README, CLAUDE.md, `report.ts`; T5.V live walk through a real MCP client against a local QC-Link 2.24, including a read-token refusal and the older-server fallback via a stub. (FR-8, NFR-1..3)

Phases 2 and 3 are independent after Phase 1 and may be separate PRs; Phase 4 needs Phase 3 (T3.2's repo setting).

## Decisions made while planning

All six owner decisions are in spec §4 and are `assumed — flag for review`; the plan builds the recommended option of each.

- **D-1** write both the column and the `source:<id>` label (recommended) — column only is a one-line change in T3.2/T4.1 if the owner chooses it, but breaks the adoption pass's input and the older-server path.
- **D-2** a bounded adoption pass here (20 pages of 100) — recommended over asking for a backend backfill re-run.
- **D-3** `QC_LINK_SOURCE_REPO`, default `innago-functional-cases` — recommended over a required argument.
- **D-4** per-call cap 200 on ≥2.24, 100 below.
- **D-5** argument names `sourceRepo` and `customProperty`.
- **D-6** new inputs refused by name on older servers; existing inputs keep working (recommended).

## Constitution check

| Principle | Here |
|---|---|
| III spec first | **Not yet Approved** — no `src/` change until the owner sets `status: Approved` |
| VI no database | HTTP to QC-Link only; no driver added |
| Hard rule 4 | Access is the user's; local checks only narrow what is sent |
| Hard rule 5/6 | Refusals surfaced; no retry; no second credential; `QC_LINK_SOURCE_REPO` is not a secret |
| Hard rule 10 | Nothing deletes; bulk bounded (≤200 on 2.24, ≤100 below) and previewed above 50; the adoption pass is bounded (20 pages) |
| Gate 8 | Through a real MCP client against a local QC-Link 2.24, with a read-token refusal and an older-server stub as negative paths |
