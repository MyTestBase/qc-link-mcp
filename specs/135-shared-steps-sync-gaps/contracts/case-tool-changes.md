# Contract: changes to the case tools

**Feature**: `135-shared-steps-sync-gaps` · Phase A: FR-5, FR-6 (no version gate) · Phase B: FR-7..FR-12 (**blocked on backend 135 / contract 2.25**; every Phase B input is gated, see the bottom). Argument text is reviewed contract text.

## Phase A — `create_test_case`, `update_test_case` (FR-5)

`steps` items become **either** an inline step **or** a reference:

```
steps: Array< { action, testData?, expectedResult? }  |  { sharedStep: "<exact group name or group id>" } >   (max 200, in order, mixed freely)
```

Both shapes are `.strict()`: a step with `sharedStep` and any inline key fails with `steps[i]: give either action (an inline step) or sharedStep (a shared step group), not both` (AC-5.3, before any request).

**Description sentence added** to both tools: `A step may instead be {sharedStep: "<group name or id>"} to use a shared step group (find names with get_shared_steps); the group's steps appear in that position and are changed by editing the group, not the case. Mixed with inline steps in any order.`

**Mapping**: the argument resolves against one `GET /projects/{id}/shared-steps` per call (UUID-shaped value: id first, then name; otherwise exact name) and is sent as `{sharedStepGroupId}` in the same position.
**Unresolved** (AC-5.2): `invalid_arguments`/`not_found` refusal `Shared step "X" does not exist in this project (steps[2]). Nearest: A, B. Nothing was created.` — raised **before** folders are created or the case is written. A group of another project is simply not in the list. A 400 `SHARED_STEP_NOT_IN_PROJECT` from QC-Link (a group deleted in between) is shown as received.

**Unchanged / changed** (AC-5.4, AC-5.5): `update_test_case` expands the wanted steps locally (one `GET …/shared-steps/{id}` per distinct group) and compares, position by position, `action`, `testData`, `expectedResult` **and the source group id** with the case's `typedSteps` (`sourceSharedStepGroupId`). Equal → `{updated: false, unchanged}` and no write. Inline steps sent for a case whose stored steps carry group marks → `changed` includes `steps` and the answer adds `stepsNote: "N shared step reference(s) (Group A, Group B) were replaced by copies."`. Wording when a group reference replaces copies: `copies were replaced by a reference to "X"`.

**Result additions**: `case.steps` summary unchanged; answer includes `sharedSteps: [{position, name, id}]` for the references written.

## Phase A — `get_test_case` (FR-6)

Each step in `steps` that comes from a group gains `sharedStep: {id, name}`; inline steps carry **no** `sharedStep` key (AC-6.1). Steps remain expanded, in order, with action/testData/expectedResult (AC-6.2). A case with no group steps is byte-identical to today's answer (AC-6.3). Names come from one group-list read made only when a mark exists; if that read fails the mark is `{id}` with `note: "group names unavailable: <reason>"` — the refusal is not hidden. Mapper: `toSteps` keeps `sourceSharedStepGroupId`.

## Phase B — gated at contract **2.25** (blocked on backend 135)

Gates (`CONTRACT_FEATURES`, all `'2.25'`): `caseSyncSharedSteps`, `caseProvenance`, `caseListVersion`, `caseSyncVersionGuard`, `caseSyncFieldDiff`. Below 2.25 a call using a Phase B input is refused **by name** with `describeFeature(feature)` ("X needs QC-Link API contract 2.25 or newer") and **no request is sent** (FR-12, AC-12.1); a call using none answers as on `main` (AC-12.2).

| Tool | Change | Req |
|---|---|---|
| `sync_test_cases` | `steps` items accept `{sharedStep}` (same names as above; sent to the sync endpoint as `{sharedStepGroupId}`); compared as references; inline vs stored references reports `steps` changed in the preview. On 2.24 or older a `sharedStep` step is refused naming `caseSyncSharedSteps` and contract 2.25 (AC-7.4); `create_test_case`/`update_test_case` still accept it (Phase A). | FR-7 |
| `create_test_case`, `update_test_case`, `sync_test_cases` | new optional nullable-text arguments `sourceDocumentPath`, `area`, `surface`, `declaredStatus`, `rationale`, `blockedBy` (lengths = the importer's limits, set from the backend 135 contract when it exists; a value over the limit fails that case naming the field, AC-8.3). Stored, and read back by `get_test_case` (keys added to the detail). Absent = leave; explicit `null` = clear (backend D-4). A repeat with the same values is unchanged; a changed value is named in `changed`. | FR-8 |
| `list_test_cases` | rows add `versionNumber`, `updatedAt`, `updatedBy`; new `updatedSince` (ISO 8601 date-time, inclusive; malformed → `invalid_arguments` before any request; combines with all filters and paging). | FR-9 |
| `sync_test_cases` | per-case optional `expectedVersionNumber` (integer >= 1). Stored version differs → that case is **not written** and reported `version_conflict` with `storedVersionNumber`, `updatedBy`, `updatedAt`; others proceed; the preview reports conflicts as the real run would; no version → written as today; every created/updated/unchanged row carries `versionNumber`. | FR-10 |
| `sync_test_cases` preview | each `updated` row adds `changes: {field: {from, to}}`; text over 500 characters is cut and marked `truncated: true` with the stated length; `>50 writes` still needs `confirmWrites`; below 2.25 the preview lists field names only. | FR-11 |

Description sentence added to `sync_test_cases` (reviewed): `On QC-Link API contract 2.25 or newer you can also send shared step references, provenance fields (sourceDocumentPath, area, surface, declaredStatus, rationale, blockedBy), and expectedVersionNumber per case so a case a person edited since you last read it is reported as version_conflict instead of overwritten; the preview shows each changed field's old and new value.` The final argument names for the six provenance fields are taken from the backend 135 contract; if backend 135 names them differently, this table is updated in T5.3 before code.

## Final wire names — confirmed against the merged backend (contract 2.25), 2026-11-05

- **Arguments** (this server): `sourceDocumentPath`, `area`, `surface`, `declaredStatus`, `rationale`, `blockedBy`, `expectedVersionNumber`, `updatedSince`, and `{sharedStep: "<name or id>"}` in `steps`.
- **QC-Link's own names, which answers use** (`get_test_case`, `changed`, `changes`): `sourceDocumentPath`, `sourceArea`, `sourceSurface`, `sourceDeclaredStatus`, `sourceRationale`, `sourceBlockedBy`. This server does not translate what QC-Link returns.
- **Conflict rows** carry `storedVersionNumber`, `updatedBy` and `updatedAt`; `updatedBy` holds QC-Link's `updatedById` — an id, not a name. List rows carry `versionNumber`, `updatedAt`, `updatedBy` (the same id).
- A dry-run `created` row has no `id` and no version, exactly as in 2.24; real `created`, `updated` and `unchanged` rows carry `versionNumber`.

