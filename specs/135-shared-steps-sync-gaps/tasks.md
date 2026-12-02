# Tasks: Shared steps end to end, and the case-sync gaps from innago-functional-cases

**Feature**: `135-shared-steps-sync-gaps` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Contracts**: [contracts/](./contracts/)
**Issue**: [qc-link-mcp#56](https://github.com/innago-property-management/qc-link-mcp/issues/56) (board 45, milestone `135 — shared-steps-sync-gaps`) · **Backend**: 135 (`../qc-link-backend/specs/135-shared-steps-sync-gaps/spec.md`, Approved) — Phase B only, contract 2.25

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` >=80% on
changed files (vitest) · `integration` tools driven against a real running QC-Link API · `bdd`
scenario in manual_tests_bdd.md · `k6` `[~]` here, no HTTP surface of its own · `e2e` `[~]` always,
no UI · `live` exercised **through a real MCP client** against a running QC-Link (Constitution
Principle V — **required before commit/push**; includes the role-refusal negative path) · `deploy` release — **not pursued**, owner ruling
2026-11-04 (see the end of this file)

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

One task per commit: `<type>(mcp): <summary> [T<phase>.<n>]`. Tasks marked **[P]** may run in parallel (different files, no shared state).
**Phase B tasks were blocked** until backend 135 merged and a QC-Link under test reported contract **2.25** — both done 2026-11-05 (`GET /api/version`).

---

## Phase 1: Foundations (Phase A — shared steps)

- [x] **T1.1** — `FR-4, NFR-3` — `QcLinkWriteClient.delete(path)` that accepts only `/projects/{id}/shared-steps/{uuid}` and refuses every other path locally as `invalid_arguments`; the write guard still runs first; sent once, never retried; header comment and the 128 "no delete" test updated to the one allowlisted shape
`src/client/QcLinkWriteClient.ts`, `src/client/QcLinkWriteClient.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [~] integration (N/A: exercised through T2.4's integration test) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). Unit: delete allowlist + refusals in QcLinkWriteClient.test.ts. Live: DELETE sent only for delete_shared_step; Tester delete refused 403 as received; a list of ids refused before any request. No-retry is proven by the unit test, not counted on the wire.

- [x] **T1.2** — `FR-1, FR-5, FR-6, NFR-2` — `sharedStepSupport.ts`: bounded group list (200, says when cut), resolve name-or-id, nearest names, local expansion of wanted steps, usage count and first-ten read; `mappers/entities.ts` `toSteps` keeps `sourceSharedStepGroupId` as `sharedStep`
`src/tools/sharedStepSupport.ts`, `src/tools/sharedStepSupport.test.ts`, `src/mappers/entities.ts`, `src/mappers/entities.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [~] integration (N/A: covered by T2.1 and T3.x integration tests) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. Live: unknown name -> not_found with nearest names (fix found by the integration test: a longer variant of an existing name was not matched; nearestNames now matches both directions, unit-tested).


## Phase 2: The group tools (Phase A)

- [x] **T2.1** — `FR-1, NFR-1, NFR-2` — `get_shared_steps` (list / one by id or exact name / usage page); added to `TOOL_REGISTRY`; `MAX_DEFAULT_TOOLS` 15 -> 16 and `registry.test.ts` amended; **106 AC-9.1 amended to 16 (spec 106 patch/minor bump + Change Log row, owner D-1)**; fixtures of 500 groups and a 100-step group under 25 KB
`src/tools/sharedSteps.ts`, `src/tools/sharedSteps.test.ts`, `src/tools/registry.ts`, `src/tools/registry.test.ts`, `specs/106-mcp-read-surface/spec.md`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. Registry 16 read tools (read token lists exactly 16). 106 AC-9.1 amended to 16 -> spec 0.3.0, status Review (needs the owner to set Approved). Size bounds (500 groups, 100 steps < 25 KB) are unit-tested only; no live size check.

- [x] **T2.2** — `FR-2, NFR-4` — `create_shared_step`: argument validation before any request, duplicate-name pre-check against the group list (already exists / identical), single POST, refusals as received
`src/tools/sharedStepWrites.ts`, `src/tools/sharedStepWrites.test.ts`, `src/tools/writeRegistry.ts`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. create twice -> alreadyExists/identical, nothing created; Viewer create refused 403 as received; read token not offered the tool.

- [x] **T2.3** — `FR-3, NFR-4` — `update_shared_step`: unchanged detection, rename collision, `confirmUsage` equals the live-case count else nothing is written and the first ten cases are listed, whole-list replacement reported with before/after counts
`src/tools/sharedStepWrites.ts`, `src/tools/sharedStepWrites.test.ts`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. Without confirmUsage: updated:false, needsConfirmation, usageCount 1, the case listed, nothing written; with confirmUsage:1: replaced; identical repeat: unchanged; rename onto another live name: alreadyExists naming it. Live finding: update required steps, so a rename meant re-sending every step -> steps made optional (kept steps are re-read and re-sent); 2 unit tests; contract text updated; rename-only re-walked live.

- [x] **T2.4** — `FR-4, NFR-3` — `delete_shared_step`: one id, exact `confirmName`, 409 `SHARED_STEP_IN_USE` shown with the count and the usage-read pointer, Tester 403 as received; `writeSurface.test.ts` AC-6.4 amended to allow exactly this one name; write tools 11 -> 14; **128 AC-6.4 amended (spec 128 minor bump + Change Log row + owner re-approval already given by D-2)**
`src/tools/sharedStepWrites.ts`, `src/tools/sharedStepWrites.test.ts`, `src/writeSurface.test.ts`, `src/tools/writeRegistry.ts`, `specs/128-mcp-write-surface/spec.md`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. wrong confirmName: deleted:false with name + usageCount; in use: QC-Link 409 SHARED_STEP_IN_USE with the count and the usage pointer; after unlink: deleted, name reusable; Tester refused 403 (project_admin required) and the group survived. 128 AC-6.4 amended -> spec 0.2.0, status Review (needs the owner to set Approved). Write tools 14. Contradiction left for a decision: 128 NFR-1 still says no tool can delete.


## Phase 3: Cases use and show shared steps (Phase A)

- [x] **T3.1** — `FR-5` — `{sharedStep}` steps in `create_test_case` and `update_test_case`: strict inline-or-reference schema, one group list per call, refusal by name before any folder or case is written, reference-aware diff (`diffCase` compares the group id when either side has a mark), "replaced by copies" note
`src/tools/testCaseWrites.ts`, `src/tools/caseSupport.ts`, `src/tools/testCaseWrites.test.ts`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. Case created with group + inline step; missing group refused before anything written; step both inline and reference refused; inline-only update says the reference was replaced by copies.

- [x] **T3.2** — `FR-6` — `get_test_case` marks each group-derived step with `{id, name}`; inline steps carry no mark; a case with no group steps is byte-identical to today; names from one group read, id-only with a note if it fails
`src/tools/testCases.ts`, `src/tools/testCases.test.ts`, `tests/integration/sharedSteps.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). integration: tests/integration/sharedSteps.test.ts 17/17 (read-write token) and the older suites 50/50 (read-only token) against the live backend. live: SDK stdio client on dist/index.js against local QC-Link 2.24 (backend on :3000, local Postgres), 29 checks ALL PASSED, no token in any output; transcript attached to qc-link-mcp#56. get_test_case marks group steps {id,name}, inline step unmarked; the group edit shows through the reference.


## Phase 4: Documentation and verification (Phase A)

- [x] **T4.1** — `FR-4, NFR-1` — README tool table and troubleshooting (16 read / 14 write), CLAUDE.md (intro, current state, tool counts, the delete exception written down), `report.ts` instructions, `readme.test.ts`; **owed outside this repo:** `BRD-INTEG-2` 1.3.2 delete exception in `../qc-link-backend/specs/brds/` (not editable from here — hand-off recorded in the evidence)
`README.md`, `CLAUDE.md`, `src/report.ts`, `src/readme.test.ts`, `src/report.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation) · [~] bdd (N/A: documentation; no scenario) · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: build ok · lint 0 warnings · unit 591/591 (38 files) · spec:validate PASS — all re-run by the orchestrator 2026-11-05 (the coder agent's report was not taken on trust). Docs asserted by readme.test.ts / report.test.ts. Live (real SDK client, tools/list against QC-Link 2.24): 16 tools with a read token and 30 with a read-write token (16 read + 14 write) — the counts the README, CLAUDE.md and report state. Hand-off owed outside this repo: BRD-INTEG-2 1.3.2 in qc-link-backend/specs/brds/ must record the delete_shared_step exception and the read cap 16.

- [x] **T4.V** — `FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, NFR-1, NFR-2, NFR-3, NFR-4` — Phase A live walk through a real MCP client (SDK stdio client on `node dist/index.js`) against a **local** QC-Link: create group (3 steps) -> case with group then one inline step -> `get_test_case` marks -> usage 1 -> update with `confirmUsage` -> second identical update unchanged -> delete refused while used (409 + count) -> unlink case, delete, name reused; **negative paths: a Viewer read-write token cannot create a group; a Tester cannot delete one (403 as received, no retry); read token is not offered the four group write tools; another company's project answers not found**; a proxy reporting 2.18 for the older-QC-Link path; 500-group and 100-step size checks; BDD scenarios recorded in `manual_tests_bdd.md`
none (verification)
  - files:   - [x] spec · [~] impl (N/A: verification) · [~] unit (N/A: verification) · [~] integration (N/A: verification) · [~] bdd (N/A: verification) · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: Phase A live walk, 2026-11-05, local QC-Link 2.24→2.25: 29 checks ALL PASSED (create/repeat/use in a case/marks/usage/confirmUsage/unchanged/delete refused while used/delete after unlink/name reuse; Viewer create 403; Tester delete 403; read token not offered the write tools; another company's project not found; a 2.18 proxy) + rename-without-steps re-walked; integration `sharedSteps` 17/17. Merged as PR #57. 500-group/100-step bounds are unit-tested only.


## Phase 5: Sync gaps (Phase B — backend 135 merged, contract 2.25)

- [x] **T5.1** — `FR-12` — five `CONTRACT_FEATURES` entries at `'2.25'` (`caseSyncSharedSteps`, `caseProvenance`, `caseListVersion`, `caseSyncVersionGuard`, `caseSyncFieldDiff`) with `FEATURE_LABELS`, all in `FALLS_BACK`; `NEWEST_USED_CONTRACT` `'2.25'`; test doubles stay pinned to 2.22; confirm the QC-Link under test reports 2.25
`src/client/version.ts`, `src/client/version.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [~] integration (N/A: the live walk T5.V confirms the reported version) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: the server reports 2.25; five 2.25 entries with labels, all fall back; 2 new `version.test.ts` tests.

- [x] **T5.2** — `FR-7, FR-12` — `sync_test_cases`: `{sharedStep}` steps resolved to `{sharedStepGroupId}`, repeat sync unchanged, group content change is not a case change, inline-over-reference reported in the preview; below 2.25 refused by name naming the contract
`src/tools/syncTestCases.ts`, `src/tools/syncTestCases.test.ts`, `src/tools/syncServer.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: `{sharedStep}` in a sync creates the case holding the group (marked on `get_test_case`); repeat unchanged; an unknown name fails that case only (`shared_step_not_found`) while the other is written; on 2.24 refused by name, nothing sent.

- [x] **T5.3** — `FR-8, FR-12` — provenance arguments (`sourceDocumentPath`, `area`, `surface`, `declaredStatus`, `rationale`, `blockedBy`) on create, update and sync; read back by `get_test_case`; over-limit value fails that case naming the field; below 2.25 refused by name; final names and limits confirmed against the backend 135 contract first
`src/tools/testCaseWrites.ts`, `src/tools/syncTestCases.ts`, `src/mappers/entities.ts`, `src/tools/testCases.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: six provenance arguments written on a sync and read back under QC-Link's names (`sourceArea`…); a provenance-only change is `updated` with `changes {from,to}`; `null` clears; on 2.24 refused by name.

- [x] **T5.4** — `FR-9, FR-12` — `list_test_cases` rows carry version, last edit and editor; `updatedSince` (validated ISO 8601, inclusive, combines with filters); below 2.25 refused by name
`src/tools/testCases.ts`, `src/mappers/entities.ts`, `src/tools/testCases.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: `updatedSince` rows carry `versionNumber`, `updatedAt`, `updatedBy` (the editor's id); a future time is QC-Link's 400 shown as a refusal; malformed refused locally; on 2.24 refused by name; Viewer can still read.

- [x] **T5.5** — `FR-10, FR-12` — `expectedVersionNumber` per case in `sync_test_cases`; `version_conflict` rows with stored version and editor, the rest written, preview reports conflicts, every written/unchanged row carries `versionNumber`; no version = written as today
`src/tools/syncTestCases.ts`, `src/tools/syncServer.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: after a person (Tester) edited the case, a sync naming the old `expectedVersionNumber` → `version_conflict` with `storedVersionNumber`, `updatedBy`, `updatedAt`; the other case in the call created; the person's edit survived; not retried. **Not verified:** whether feature 134's one-time adoption pass bumps `versionNumber` (a first sync naming a version for such a case could conflict once).

- [x] **T5.6** — `FR-11, FR-12` — field-level preview: `changes: {field: {from, to}}` for each updated row, long text cut at the stated length with `truncated`, `confirmWrites` rule unchanged, field names only below 2.25
`src/tools/syncTestCases.ts`, `src/tools/syncServer.test.ts`
  - files:   - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. Live: a provenance change shows `changes {from,to}`; 52 updates without `confirmWrites` give a preview that writes nothing and shows `changes`; on 2.24 `changed` only.

- [x] **T5.7** — `FR-12` — gating suite `adopt135.test.ts`: on 2.24 every Phase B input refused by name with no request sent, and every call with no Phase B input answers as on `main`; Phase A tools unaffected; docs (README, CLAUDE.md `NEWEST_USED_CONTRACT` 2.25)
`src/tools/adopt135.test.ts`, `README.md`, `CLAUDE.md`
  - files:   - [x] spec · [x] impl · [x] unit · [~] integration (N/A: the 2.24 fallback is walked live in T5.V through a stub) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. `adopt135.test.ts` 30 tests (2.24: every Phase B input refused by name, zero requests; no-Phase-B-input sync sends exactly the 2.24 body); the live 2.24 proxy walk agrees: updatedSince, expectedVersionNumber, provenance and `{sharedStep}`-in-sync refused naming 2.25, a plain sync and `create_test_case` with `{sharedStep}` still work.

- [x] **T5.V** — `FR-7, FR-8, FR-9, FR-10, FR-11, FR-12` — Phase B live walk through a real MCP client against a local QC-Link **2.25**: sync of cases with references twice (second all unchanged); provenance written and read; `updatedSince` list; a person's edit then a sync naming the old version -> `version_conflict`, others written; preview with old/new values; **negative paths: a Viewer cannot sync (403 as received); read token not offered `sync_test_cases`**; the 2.24 fallback via a stub; BDD scenarios recorded
none (verification)
  - files:   - [x] spec · [~] impl (N/A: verification) · [~] unit (N/A: verification) · [~] integration (N/A: verification) · [~] bdd (N/A: verification) · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: 2026-11-05, re-run by the orchestrator (not the coder agent's report): build ok · lint 0 warnings · unit 631/631 (39 files) · spec:validate PASS · integration against the live backend: `syncGaps` 9/9 + `sharedSteps` 17/17 (read-write token) and the older suites 49/50 with a read-only token — the 1 failure (`readSurface` FC-MCP-22: a 100-row page is cut at the 25,000-character bound and no longer parses) **fails identically without Phase B** (stashed and re-run): the first project is now my own k6 throwaway project with wordy rows; Phase B's three row fields add ~107 characters per row (about 283 → 390), so fewer rows fit under the bound, but the page already overflowed before · live walk `walk3.mjs` through the SDK stdio client against local QC-Link 2.25, 26 checks ALL PASSED, no token in any output, incl. a proxy reporting 2.24. All of the above plus: read tool count 16 and write 14 (30 with a read-write token, 16 with a read token); Viewer sync refused 403 as received; qc-link-backend 135 merged (PRs #739, #740), gate 9a closed on dev. Not done: a real 2.18/2.24 build (a proxy rewrites the reported version); the 500-group/100-step bounds live (unit only).


---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.2, T2.1, T4.V |
| FR-2 | T2.2, T4.V |
| FR-3 | T2.3, T4.V |
| FR-4 | T1.1, T2.4, T4.1, T4.V |
| FR-5 | T1.2, T3.1, T4.V |
| FR-6 | T1.2, T3.2, T4.V |
| FR-7 | T5.2, T5.V |
| FR-8 | T5.3, T5.V |
| FR-9 | T5.4, T5.V |
| FR-10 | T5.5, T5.V |
| FR-11 | T5.6, T5.V |
| FR-12 | T5.1..T5.7, T5.V |
| NFR-1 | T2.1, T4.1, T4.V |
| NFR-2 | T1.2, T2.1, T4.V |
| NFR-3 | T1.1, T2.4, T4.V |
| NFR-4 | T2.2, T2.3, T4.V |

## Status

Derived from the checkboxes above (Principle VIII): every task T1.1–T5.V is `[x]` with evidence (2026-11-05); Phase A merged as #57, Phase B in the PR for branch `feat/135-mcp-sync-2-25`. Gate 9 is not pursued (owner ruling 2026-11-04). Open: the one data-dependent integration test noted under T5.V, and whether the 134 adoption pass bumps a case's `versionNumber`.

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended. Phase B needs QC-Link contract 2.25 or newer; Phase A needs none.
