# Plan: Shared steps end to end, and the case-sync gaps from example-functional-cases

**Feature**: `135-shared-steps-sync-gaps` · **Spec**: [spec.md](./spec.md) (Approved, 0.1.1) · **Issue**: not yet created (`sibling_issue: null`) · **Sibling**: backend 135 (`../qc-link-backend/specs/135-shared-steps-sync-gaps/spec.md`, Approved 0.1.1) — Phase B only
**Contracts**: [contracts/shared-step-tools.md](./contracts/shared-step-tools.md) · [contracts/case-tool-changes.md](./contracts/case-tool-changes.md)

## Constitution check

| Principle | Here |
|---|---|
| I / III spec first | Spec is `Approved` 0.1.1 (owner, 2026-11-05, D-1..D-3 as drafted). No `src/` change before the first task starts. |
| II traceability | Every task cites `FR-*`/`NFR-*`; every test title will cite its FR (`describe('FR-3: …')`). |
| VI no database | HTTP to QC-Link only; no driver added. |
| VI authorization inheritance | Roles are QC-Link's: Viewer reads, Tester writes, Project Admin deletes (checked in `sharedStep.routes.ts`). This server adds no role check; a 403 is shown as received. |
| VI never mask / never retry | 401/403/404/409/429 from a group call are refusals (`refusal()`); the write client sends once. |
| VI destructive tools bounded (hard rule 10) | `delete_shared_step`: one group per call, `confirmName` equals the exact name, QC-Link refuses a group in use. **This is the first delete in this repo** and an exception to "nothing deletes" (owner D-2, 2026-11-05). See *Delete exception* below. |
| VII layers | Tools build no URLs beyond the paths the clients already take (`/projects/{id}/shared-steps…`, same style as `testCaseWrites.ts`); the client knows nothing of MCP; step marks are mapped in `mappers/entities.ts`. |
| VII tool descriptions are contract | Reviewed text for every new tool and every changed argument is in `contracts/`. |
| IV gates | Nine gates inline in `tasks.md`; gate 8 includes the role negative paths; gate 9 is `[!] 9 (…)` per the owner ruling 2026-11-04. |
| X functional suite | `specs/functional/shared-steps/functional-cases.md`, 100% of FR/NFR/AC mapped. |

Re-check after design: no violation; one **documented exception** (delete) and two **amendments** of earlier specs' acceptance criteria (106 AC-9.1, 128 AC-6.4), both authorised by owner decisions D-1 and D-2.

## Technical context

- Node >=20 · TypeScript ESM · zod 3 · vitest 3; unit tests beside the code; test doubles `tests/support/fakeClient.ts` / `fakeWriteClient.ts` (default contract pinned to 2.22, so no existing test changes when `NEWEST_USED_CONTRACT` moves in Phase B).
- Phase A touches no contract gate. Phase B adds five `CONTRACT_FEATURES` entries at 2.25 and moves `NEWEST_USED_CONTRACT` to 2.25.

## What the backend actually does (read-only check, 2026-11-05)

Checked in `../qc-link-backend` (`sharedStep.routes.ts`, `sharedStep.controller.ts`, `sharedStep.service.ts`, `testCaseSteps.service.ts`, `apiContractHistory.ts`, `SharedStepGroup.ts`). These facts drive `contracts/`.

| Question | Finding |
|---|---|
| Routes and roles | `GET /projects/:pid/shared-steps`, `/:id`, `/:id/usage` → Viewer. `POST`, `PUT /:id` → Tester. `DELETE /:id` → **Project Admin** (`requireProjectAdmin`; a code comment says "Project Owner and above"; the spec's "Project Admin" matches the middleware). `:id` is validated as a UUID (400 otherwise). Cross-company project → 404 from `requireProjectTenancy`. |
| **Spec §12: do the routes exist on every supported contract?** | **Yes, as far as can be determined.** The routes were added on 2026-09-18 (commit `58435f91`, feature 109 T1.2). `apiContractHistory.ts` was created on 2026-10-26 and starts at **1.0, "the first published compatibility number"**; none of its entries (1.0 to 2.24) adds, changes or mentions shared steps, so they predate the numbering and are present in every contract this client supports (1.x and 2.x). **Not verifiable here:** no 1.x/2.18 build or stub of the backend was run; the claim rests on git history and the contract history only. The plan therefore adds no gate for Phase A and tasks T4.V walks a 2.18 stub (which already exists as a proxy approach from 134) to confirm. |
| List response | `data` is a **bare array** (not paged, no `total`), ordered by name, each `{id, name, description, stepCount, usageCount, createdAt, updatedAt}`; `usageCount` counts live cases (DISTINCT). **There is no server bound**, so the 200-row bound of NFR-2 is applied here, and "bounded" is said when the array is longer than 200. |
| One group | `data` = the summary plus `steps: [{id, ordinal, action, testData, expectedResult}]`, sorted by ordinal. Not found / other project / deleted → 404 `NOT_FOUND`. |
| Usage | `GET …/:id/usage?page&limit` → `data: {count, testCases: [{id, key, title, status}]}`; `count` is all live cases using the group, `testCases` is one page ordered by key. `limit` is capped at **100** by `getPaginationParams` (default 20), so a 200-row answer is two pages. |
| Create / replace | Body `{name, description?, steps:[{action, testData?, expectedResult?}]}`. `name` trimmed; validation 400 `VALIDATION_ERROR`: name required, `steps` non-empty, `steps[i].action` non-blank. Replace deletes and re-inserts the whole step list (ordinals 1..n), so "replaces the whole list" (AC-3.4) is the API's own behaviour. 201 on create, 200 on replace. |
| **Duplicate name** | Enforced only by the partial unique index `UQ_ssg_project_name` (`projectId`, `name`) `WHERE isDeleted = false`. **The service has no duplicate check and `errorHandler.ts` has no 23505 mapping**, so a duplicate name from a create or rename surfaces as an unhandled 500 with an error id. The MCP must therefore **pre-check against the group list** (exact, trimmed, case-sensitive — the index is) to report "already exists" (AC-2.2, AC-3.5); a race still shows the 500 as received. |
| **Name length** | `name` is `varchar(255)`; the API does not validate length (an over-long name would be a 500, not a 400). The "limit QC-Link states" in AC-2.3 is therefore taken from the column: **255**, checked here. |
| Delete | Soft delete. In use → 409 `SHARED_STEP_IN_USE`, message `This shared step group is referenced by N test case(s) and cannot be deleted.`; FK `RESTRICT` backs it. Answer `{success: true, message: 'Shared step group deleted'}` (no `data`). The name is reusable afterwards (partial index). |
| Case writes | `POST/PUT test-cases` steps accept `{sharedStepGroupId}` or `{action, testData, expectedResult}` per step; a group not in the project or deleted → 400 `SHARED_STEP_NOT_IN_PROJECT` naming the ids. |
| Case reads | Detail carries `typedSteps` (expanded; each `{ordinal, action, testData, expectedResult, sourceSharedStepGroupId, readOnly}`). **The stored shape (the reference) is not returned**: a reference shows as its expanded steps, each marked with the group id. Reference marks lose the group's *name*. |

Consequences recorded as design points:

1. **Groups cannot be empty** (create/replace refuse zero steps), so an expanded view never hides a reference: comparing the wanted steps *expanded locally* with the stored `typedSteps` including `sourceSharedStepGroupId` is exact (two adjacent references to one group expand identically either way). This is how AC-5.4/AC-5.5 are decided in Phase A, with no API change.
2. A reference mark needs the group's **name** (AC-6.1): `get_test_case` reads the group list once, only when at least one step carries a mark, and falls back to the id with a note if that read fails.
3. Because groups have no server bound and usage pages at 100, the support module owns every bound (NFR-2).

## Architecture

```
registry.ts       TOOL_REGISTRY += getSharedSteps        MAX_DEFAULT_TOOLS 15 -> 16   (106 AC-9.1 amended, D-1)
writeRegistry.ts  WRITE_TOOL_REGISTRY += createSharedStep, updateSharedStep, deleteSharedStep   count 11 -> 14 (MAX_WRITE_TOOLS 15 unchanged)
sharedSteps.ts          get_shared_steps      (read)   list | one by id/name | usage page
sharedStepWrites.ts     create/update/delete  (write)
sharedStepSupport.ts    listGroups (bounded 200, says when cut) · resolveGroupRef(name|id) · nearestNames · expandWanted · usage count
QcLinkWriteClient.ts    + delete(path): allowlisted to /projects/{id}/shared-steps/{uuid} ONLY
testCaseWrites.ts       steps: inline | {sharedStep}  → {sharedStepGroupId}; diff with group marks
caseSupport.ts          diffCase compares expanded steps incl. group id when either side has a reference
mappers/entities.ts     toSteps keeps sourceSharedStepGroupId → `sharedStep: {id, name?}`
testCases.ts            get_test_case adds names to marks
```

- **The delete exception is a code boundary, not just text.** `QcLinkWriteClient` today has `post` and `put` and "no delete, because no tool may delete" (128 AC-6.4). T1.1 adds `delete(path)` that refuses (locally, before any request, as `invalid_arguments`) every path that is not exactly `/projects/<id>/shared-steps/<uuid>`. The read client and escape hatch never gain it. `writeSurface.test.ts` AC-6.4 ("no write tool has delete in its name") is amended to an explicit allowlist of one name, `delete_shared_step`, and a new test proves any other path is refused by the client.
- **Idempotence (NFR-4).** Create pre-checks the list: an existing group with the same name *and identical steps/description* is reported `created: false, alreadyExists: true, identical: true`; same name with different content is "already exists" naming it (never overwritten). Update reads the group and compares name, description and steps; identical writes nothing (AC-3.3). A repeated step reference update likewise writes no version (AC-5.4).
- **Update confirmation (TD-5).** `update_shared_step` reads the group (and its usage `count`) before writing; `n >= 1` and `confirmUsage !== n` → nothing written; the answer lists the first ten cases (one usage page, `limit=10`). The count is re-read on the confirming call, so a changed number refuses again.
- **Delete order.** read group → compare `confirmName` (exact) → on mismatch answer with name and usage count, no DELETE → else DELETE once; a 409 `SHARED_STEP_IN_USE` is shown with the count and "read the usage with `get_shared_steps` usage" (AC-4.3).
- **Case step references.** `{sharedStep: "<name or id>"}`: 36-char UUID → id; else exact name; both resolved against **one** group list per call. Unresolved → refusal by name, with nearest names, **before** any folder is created or case written (AC-5.2). Sent as `{sharedStepGroupId}`. A step with both inline fields and `sharedStep` fails the schema (strict objects) with a message naming the step (AC-5.3).
- **Phase B** adds per-feature gates in `version.ts` (`caseSyncSharedSteps`, `caseProvenance`, `caseListVersion`, `caseSyncVersionGuard`, `caseSyncFieldDiff`, all `'2.25'`, all in `FALLS_BACK` so startup does not call them unavailable; `NEWEST_USED_CONTRACT` `'2.25'`). **Unlike 134, a Phase B input on an older QC-Link is refused by name** (FR-12), never silently dropped; a call without Phase B input runs the 134 paths unchanged. In `syncServer` the request step becomes `{sharedStepGroupId}` per backend TD-2 (names resolved here); rows add `versionNumber` / `changes` / `version_conflict`, which the mapper reads only when present.

## Phases

**Phase A — shared steps (this repo only; ships first; no QC-Link version needed)**

1. **Foundations** — T1.1 allowlisted `delete` on the write client (FR-4, NFR-3); T1.2 `sharedStepSupport.ts` and the step-mark mapper (FR-1, FR-5, FR-6, NFR-2).
2. **Group tools** — T2.1 `get_shared_steps` + read cap 15→16 + amend 106 AC-9.1 (FR-1, NFR-1, NFR-2); T2.2 `create_shared_step` (FR-2, NFR-4); T2.3 `update_shared_step` (FR-3, NFR-4); T2.4 `delete_shared_step` + amend 128 AC-6.4 test (FR-4, NFR-3).
3. **Cases** — T3.1 `{sharedStep}` in `create_test_case` / `update_test_case` and reference-aware diff (FR-5); T3.2 `get_test_case` marks (FR-6).
4. **Docs and verification** — T4.1 README, CLAUDE.md, `report.ts`, the BRD-INTEG-2 1.3.2 delete exception (FR-4); T4.V Phase A live walk (all Phase A FRs, NFR-1..4, role negative paths, 2.18 stub).

**Phase B — sync gaps (BLOCKED on backend 135 / contract 2.25)**

5. **Gate entries** — T5.1 five `CONTRACT_FEATURES` entries (FR-12).
6. **Sync and reads** — T5.2 references in `sync_test_cases` (FR-7); T5.3 provenance arguments (FR-8); T5.4 `list_test_cases` version fields + `updatedSince` (FR-9); T5.5 version guard (FR-10); T5.6 field-level preview (FR-11).
7. **Fallback and verification** — T5.7 gating suite `adopt135.test.ts` and 2.24 behaviour unchanged (FR-12); T5.V Phase B live walk against local QC-Link 2.25.

Phase A tasks T2.x, T3.x are independent of each other after T1.2 except T2.x → T3.1 (T3.1 reuses the support module only, so it may follow T1.2 directly). Phase B must not start until backend 135 is merged and `GET /api/version` reports 2.25 (T5.V confirms).

## Tool-surface review (NFR-1)

| Group | Before | After | Cap |
|---|---|---|---|
| Read (`TOOL_REGISTRY`) | 15 | **16** (`get_shared_steps`) | `MAX_DEFAULT_TOOLS` 15 → 16; `registry.test.ts` and the AC-9.1 text amended together in T2.1 (D-1). |
| Write (`WRITE_TOOL_REGISTRY`) | 11 | **14** (`create_shared_step`, `update_shared_step`, `delete_shared_step`) | `MAX_WRITE_TOOLS` stays 15. |

Alternatives rejected: folding groups into `qc_link_read` (undiscoverable); three read tools (spec TD-2); one write tool with an action argument (spec TD-3).

## Delete exception (D-2) — documents to change

- **This repo:** `CLAUDE.md` (the "Nothing deletes, ever" sentences in the intro and *Current state*), `README.md`, `src/tools/writeRegistry.ts` comment, `src/client/QcLinkWriteClient.ts` header comment, `specs/128-mcp-write-surface/spec.md` AC-6.4 (clarified: "except one shared step group at a time, feature 135 FR-4" — a **change**, bump 128's requirement minor + Change Log and needs the owner's re-approval, which D-2 already gives; recorded in T2.4 evidence).
- **Backend repo (not editable from here):** `BRD-INTEG-2` 1.3.2 "what is built and what remains" must record the delete exception. That file is in `../qc-link-backend/specs/brds/`; the edit is a backend docs change and is listed as an owed hand-off in T4.1, not done by this feature's branch.

## Test strategy

- **Unit** (vitest, fake clients): `src/tools/sharedSteps.test.ts` (FR-1, NFR-2 with 500 groups and a 100-step group under 25 KB), `sharedStepWrites.test.ts` (FR-2..4, NFR-3, NFR-4), `testCaseWrites.test.ts` / `testCases.test.ts` appended (FR-5, FR-6), `registry.test.ts` and `writeSurface.test.ts` amended (NFR-1). Phase B: `syncTestCases.test.ts`, `syncServer.test.ts` appended; `src/client/version.test.ts`; `src/tools/adopt135.test.ts` (FR-12).
- **Integration** (`tests/integration/sharedSteps.test.ts`, real QC-Link): create → read → case with reference → usage → update with confirmation → delete refused while used → delete after.
- **BDD**: `manual_tests_bdd.md`. **Functional suite**: `specs/functional/shared-steps/functional-cases.md`.
- **Live (gate 8)**: through a real MCP client (SDK stdio client on `node dist/index.js`) against a local QC-Link: as Tester (read-write), a **Viewer** read-write token (refused create), a **Tester** (refused delete), a read token (write tools absent), another company's project (404), a 2.18 stub proxy for the older-QC-Link path.

## Complexity tracking

| Item | Why it is needed |
|---|---|
| A `delete` method on the write client | FR-4; kept to one path shape so the bound is code, not convention. |
| Local expansion of wanted steps to decide "unchanged" | The API returns only expanded steps; without it a reference could not be told from a copy. |
| Pre-check of duplicate names | The API gives a 500, not a 409, for a duplicate (see check above). |

## Deferred / descoped

- Requirements by external reference (136), automation links, data-driven rows, `blocked` status (spec §2).
- Asking the backend to return the stored step shape or a duplicate-name 409 on the shared step routes: backend 135's spec says those routes are unchanged (its §2). Raised as spec defects below, not scheduled.
