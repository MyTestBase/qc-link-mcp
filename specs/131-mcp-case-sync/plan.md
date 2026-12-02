# Plan: MCP Case Sync — read cases in full, find them by source ID, move them, push them in bulk, link them, give them custom fields

**Feature**: `131-mcp-case-sync` · **Spec**: [spec.md](./spec.md) (Review, 0.1.0) · **Issue**: innago-property-management/qc-link-mcp#48

## Architecture

No new layer and no backend change. Reads extend the existing read tools and mappers; writes are added to
the **write group** (`src/tools/writeRegistry.ts`), run by the existing `QcLinkWriteClient` (post/put only,
write guard first, one attempt, never retried).

```
get_test_case ─► GET case ─► GET test-folders (path) ─► GET custom-fields (names) ─► GET issues (bounded) ─► full detail
list_test_cases ─► GET cases (labels filter, substring) ─► confirm exact source/label here ─► rows with path
update_test_case ─► [folderPath → ensureFolderPath] ─► merge customProperties ─► PUT {changed fields, expectedVersionNumber}
sync_test_cases ─► one project scan (source: labels) ─► diff per case ─► preview >50 ─► create / PUT changed only
link_test_case_requirements ─► POST link|unlink ─► GET case ─► report what is actually linked
link_test_case_issues ─► POST /issues/:id/test-cases/link|unlink ─► GET issue ─► report
define_custom_field ─► GET definitions ─► [exists? return it] ─► POST definition
```

- **Shared helpers, extracted from `testCaseWrites.ts`** into `src/tools/caseSupport.ts`: `findBySource`,
  `ensureFolderPath`, `labelsOf`, source-label helpers, `normaliseSteps`. `create_test_case`,
  `update_test_case` and `sync_test_cases` all call them, so the three cannot disagree on what "same case" means.
- **Folder paths**: one new mapper helper builds `id → path[]` from the whole tree (already one call) and is
  cached for the duration of a tool call. Ambiguity is impossible because the path is from the root.
- **Source/label filtering**: the request carries the server's substring `labels` filter; the exact test
  (`labelsOf(row).includes(label)` / prefix) is applied here over up to 10 pages of 100, stopping at the
  requested page size. `truncated` + `scanned` are reported (AC-2.4).
- **Custom fields**: `src/tools/customFields.ts` holds `list_custom_fields`, `define_custom_field` and the
  shared `resolveCustomProperties(definitions, input)` (name or key → key, type/option/required check,
  unknown name refused). Update reads the case, merges, sends the whole object with `expectedVersionNumber`
  (a stale version is a 409, surfaced).
- **Sync diff**: a case is `unchanged` when title, description, preconditions, expected result, normalised
  steps, priority, status, automation fields, label set, folder and each named custom value already match
  — then nothing is sent. Requirements named on a case are linked after the case write, each case's links
  verified by one re-read only for cases with requirements.
- **Concurrency**: cases are written with a small fixed concurrency (4) after the folder paths for the whole
  batch are ensured once. Failures are collected per case; nothing is retried.
- **Contract gating**: add `CONTRACT_FEATURES` entries only for capabilities the audit in T1.1 shows arrived
  after 1.x; `NEWEST_USED_CONTRACT` bumps accordingly.

## Phases

1. **Read** — T1.1 full case read, read by `sourceId`, issues; T1.2 list filters and rows. (FR-1, FR-2, FR-3, NFR-3) — *owner's priority; ships first*.
2. **Move** — T2.1 `folderPath`/`folderId` on update, shared helpers extracted. (FR-4)
3. **Custom fields** — T3.1 `list_custom_fields` + `define_custom_field`; T3.2 `customProperties` on create/update with merge. (FR-5)
4. **Links** — T4.1 requirements; T4.2 issues. (FR-6, FR-7)
5. **Bulk** — T5.1 `sync_test_cases`. (FR-8, NFR-1)
6. **Surface and docs** — T6.1 registries, counts, report instructions, README, CLAUDE.md; T6.V live walk. (FR-9, NFR-2, NFR-4)

Phase 1 can be committed and used before the rest; each phase is its own PR if the owner wants to start
the sync early.

## Decisions made while planning

- **Pull request per phase group**: PR A = phases 1–2 (read + move), PR B = 3–4, PR C = 5–6. Smaller reviews and the
  owner's "items 1 and 2 first" ordering.
- **Read-tool cap**: `list_custom_fields` takes the 15th and last default read slot (TD-13). Anything later goes
  through `qc_link_read`. Recorded so the next feature does not discover it by test failure.
- **Issues read is best-effort** and bounded; if T1.1 shows a by-case filter, use it and drop the scan.
- **Requirement keys** resolve via the same endpoint `get_requirement` uses; the exact lookup is settled in T4.1.

## Constitution check

| Principle | Here |
|---|---|
| III spec first | **Not yet Approved** — no `src/` change until the owner sets `status: Approved` |
| VI no database | HTTP to QC-Link only; no driver added |
| Hard rule 4 | Access is the user's; local checks only narrow what is sent |
| Hard rule 5/6 | Refusals surfaced; no retry; no second credential |
| Hard rule 10 | Nothing deletes; unlink removes one link; bulk is bounded (≤100) and previewed above 50 |
| Gate 8 | Through a real MCP client, with a read-token refusal and a Viewer/role refusal as negative paths |
