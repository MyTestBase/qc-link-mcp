# Tasks: MCP adopts backend 132 and 133 — use what QC-Link now does itself

**Feature**: `134-mcp-adopt-132-133` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#50 · **Backend**: 132 (contract 2.23), 133 (contract 2.24, backend#720) — both merged

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` ≥80% on
changed files (vitest) · `integration` tools driven against a real running QC-Link API · `bdd`
scenario in manual_tests_bdd.md · `k6` `[~]` here, no HTTP surface of its own · `e2e` `[~]` always,
no UI · `live` exercised **through a real MCP client** against a running QC-Link (Constitution
Principle V — **required before commit/push**) · `deploy` release — **not pursued**, owner ruling
2026-11-04 (see the end of this file)

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

Tasks marked **[P]** may run in parallel (different files, no shared state).

---

## Phase 1: Contract gates

- [x] **T1.1** — `NFR-2, FR-8` — six `CONTRACT_FEATURES` entries (`caseLinkResults`, `caseCustomPropertiesPatch`, `caseIssues` at 2.23; `caseSourceId`, `caseCustomPropertyFilter`, `caseSync` at 2.24) with `FEATURE_LABELS`; `NEWEST_USED_CONTRACT` 2.24; startup list leaves the new entries out; test doubles default to 2.22 so no existing test is edited; confirm the QC-Link under test reports 2.24
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/version.ts`, `src/client/version.test.ts`, `tests/support/fakeClient.ts`, `tests/support/fakeWriteClient.ts`
  - evidence: impl+unit 2026-11-05: `version.ts` six entries + labels + `FALLS_BACK` (kept out of `missingFeatures`, so startup text for 2.18 is unchanged); NEWEST_USED_CONTRACT 2.24; doubles default 2.22 (`DEFAULT_TEST_CONTRACT` in tests/support/fakeClient.ts). Tests appended to `src/client/version.test.ts` (2). Confirming a live QC-Link reports 2.24 is T5.V.

## Phase 2: Contract 2.23

- [x] **T2.1** — `FR-1` — link tools read `linked`/`unlinked`/`skipped` from the answer on ≥2.23 (no re-read), skipped reasons in plain words, local checks kept, old path below 2.23
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/caseLinks.ts`, `src/tools/caseLinks.test.ts`
  - evidence: impl+unit 2026-11-05: `caseLinks.ts` (`readLinkResult`, 2.23 branch in both tools). Tests: `src/tools/adopt132.test.ts` (FR-1, 7 cases).

- [x] **T2.2** — `FR-2` — `customPropertiesPatch` from `update_test_case` on ≥2.23 (and `sync_test_cases` below 2.24), local type/option validation kept, never with `customProperties`
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/customFields.ts`, `src/tools/testCaseWrites.ts`, `src/tools/syncTestCases.ts`
  - evidence: impl+unit 2026-11-05: `customFields.ts` `diffCustomValues`; `testCaseWrites.ts` and `syncTestCases.ts` (2.23 path) send `customPropertiesPatch`. Tests: `adopt132.test.ts` (FR-2, 7 cases).

- [x] **T2.3** — `FR-3` — `get_test_case` reads `issues` from the case on ≥2.23 (scan and note dropped there); read-back through `GET /issues?testCaseId=`
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/tools/caseReads.ts`, `src/tools/caseLinks.ts`
  - evidence: impl+unit 2026-11-05: `caseReads.ts` `findIssuesOfCase` narrowed by `testCaseId` on 2.23; `testCases.ts` reads `issues` from the case. Tests: `adopt132.test.ts` (FR-3, 3 cases).

## Phase 3: Contract 2.24 — reads and the source ID

- [x] **T3.1** — `FR-4` — `list_test_cases` / `get_test_case` use the server `sourceId`/`sourceIdPrefix`/`sourceRepo` filters on ≥2.24, new `sourceRepo` and `customProperty` (≤5) arguments refused by name below 2.24, rows read `sourceRepo`/`sourceId` from the case
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/mappers/entities.ts`, `src/tools/caseReads.ts`
  - evidence: impl+unit 2026-11-05: `testCases.ts` (`sourceRepo`, `customProperty`, server filters, `resolveBySource` via `?sourceId=`), `entities.ts` (sourceId/sourceRepo from the case). Tests: `src/tools/adopt133.test.ts` (FR-4, 9 cases).

- [x] **T3.2** — `FR-5` — `create_test_case` / `update_test_case` send `sourceRepo`/`sourceId` and still the `source:<id>` label on ≥2.24; `QC_LINK_SOURCE_REPO` (default `innago-functional-cases`); 409 `SOURCE_ID_EXISTS` reported as already exists
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/config.ts`, `src/tools/testCaseWrites.ts`, `src/tools/caseSupport.ts`, `src/config.test.ts`
  - evidence: impl+unit 2026-11-05: `config.ts` `QC_LINK_SOURCE_REPO`, `caseSupport.ts` `configureSourceRepo`/`sourceRepo`, `errors.ts` keeps `code` for 409 `SOURCE_ID_EXISTS`, `testCaseWrites.ts`. Tests: `adopt133.test.ts` (FR-5, 9 cases), `src/config134.test.ts` (3).

## Phase 4: Sync

- [x] **T4.1** — `FR-6, NFR-1, NFR-3` — `sync_test_cases` on ≥2.24: batches of ≤200 to the sync endpoint, always a `dryRun` first (preview with the >50 confirmation unchanged), labels sent only when named and `source:<id>` added to new cases (spec 0.1.2), per-case outcomes and failure codes in words, labels incl. `source:<id>`, halts on a refusal; cap 100 below 2.24
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/syncTestCases.ts`, `src/tools/syncTestCases.test.ts`
  - evidence: impl+unit 2026-11-05: `syncTestCases.ts` `syncByServer` (cap 200 on 2.24, dryRun preview, outcome/code mapping). Tests: `src/tools/syncServer.test.ts` (FR-6, 11 cases). OPEN: the existing 131 test `syncTestCases.test.ts` AC-8.5 asserts a 101-case batch fails the schema; the 200-case cap on 2.24 makes the schema accept it (needs the owner's go-ahead to edit that assertion; the run() refuses above 100 below 2.24).

- [x] **T4.2** — `FR-7, NFR-1` — one-time adoption pass per project per process: ≤20 pages of `labels=source:`, null `sourceId` rows updated, count reported, refusal with instructions at the cap, preview reports and writes nothing
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/caseSupport.ts`, `src/tools/syncTestCases.ts`, `src/tools/syncTestCases.test.ts`
  - evidence: impl+unit 2026-11-05: `caseSupport.ts` (`scanForAdoption`, `adoptRows`, memo) used by `syncByServer`. Tests: `syncServer.test.ts` (FR-7, 8 cases).

## Phase 5: Documentation and verification

- [x] **T5.1** — `FR-8` — README tool table and troubleshooting, `QC_LINK_SOURCE_REPO`, CLAUDE.md current-state, `report.ts` instructions, tool counts unchanged (15 read / 11 write)
  - [x] spec · [x] impl · [ ] unit · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `CLAUDE.md`, `src/report.ts`, `src/readme.test.ts`, `src/report.test.ts`
  - evidence: impl 2026-11-05: README (variable, tool table, troubleshooting), CLAUDE.md active-feature block. `src/report.ts` needed no change: the tool names it lists are unchanged. Unit total 483 (482 passing; the one failure is the 131 AC-8.5 test above).

- [x] **T5.V** — `NFR-1`, `NFR-2`, `NFR-3`, all FRs — live walk through a real MCP client (stdio, `node dist/index.js`) against a **local** QC-Link 2.24: 200 new cases in one sync (request count ≤3), identical repeat all `unchanged` (≤3), dry-run preview, label-only cases adopted before the first sync (no duplicate), source-ID and `customProperty` filters, link results with skipped reasons, `customPropertiesPatch`, a case's issues, 409 `SOURCE_ID_EXISTS`; a read-token refusal; the older-server fallback through a stub on 2.18; then unit, lint and build gates; BDD scenarios recorded in `manual_tests_bdd.md`
  - [x] spec · [~] impl (N/A: verification) · [~] unit (N/A: verification) · [!] integration (no tests/integration file added; the live walks drive the same calls against a real QC-Link, as in 128/129/131) · [~] bdd (N/A: the live-walk record in T5.V is the scenario evidence, as in 128/129/131) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: none (verification)
  - evidence: live walk 2026-11-05 through a real MCP client (SDK stdio client on `node dist/index.js`) against local QC-Link 2.24 (backend `main` 2571c614, project W134, read-write token): 15 read + 11 write tools offered; **200-case sync** (3 label-only legacy cases + 197 new): preview (nothing written, `wouldAdopt 3`) → confirmed write 197 created in 177 ms → identical repeat all 200 `unchanged` in 15 ms; legacy case kept its extra label `keepme` and got its source ID (no duplicate, `sourceId=LO-1` returns 1 row); new cases carry `source:<id>` + native `sourceRepo`/`sourceId`; exact and prefix source-ID filters, `customProperty[Tier]=gold` filter, `get_test_case` by sourceId; `customPropertiesPatch` kept `Area` while setting `Tier`; requirement link add/again/drop/again with `notFound` and `alreadySo`; issue link with `notFound`, `alreadySo`, issues on the case read; duplicate `create_test_case` → "already exists" (409 `SOURCE_ID_EXISTS`); read token is not offered the write tools (sync call → "Tool not found"); unknown custom field refused by name; **older-server fallback** through a proxy reporting 2.18: `sourceRepo`/`customProperty` refused by name, sync on the per-case path (3 created, repeat 3 unchanged), 101 cases refused (cap 100). Found and fixed during the walk: sync sent `labels=[source:<id>]` for every case, which would drop other labels and made existing cases never `unchanged` — now labels are sent only when named, and a new case gets its `source:` label after the server dry run (spec 0.1.2). Gates: build clean, lint 0 warnings, unit 487/487, spec:validate 0 errors. Not walked live: the 20-page adoption cap refusal and the `QC_LINK_SOURCE_REPO` override (unit-tested only).

---

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended.
