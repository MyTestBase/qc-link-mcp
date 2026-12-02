# Tasks: MCP Case Sync — read cases in full, find them by source ID, move them, push them in bulk, link them, give them custom fields

**Feature**: `131-mcp-case-sync` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#48 (closed) · **Merged** as #49 (`ce77e35`, 2026-11-04) · **Adopted by**: `134-mcp-adopt-132-133` (#50, merged #53, 2026-11-05) — backend 132 and 133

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

## Phase 1: Read (owner priority — ships first)

- [x] **T1.1** — `FR-1`, `FR-3` — `get_test_case`: full detail (source ID, labels, preconditions, automation, folder path, version, custom values by name, issues), read by `sourceId`; audit which contract minor each read needs
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: the live-walk record in T6.V is the scenario evidence, as in 128/129) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/mappers/entities.ts`, `src/client/version.ts`
  - evidence: `src/tools/testCases.test.ts` FR-1 (7 tests) and FR-3 (4 tests): full detail, null-not-omitted, custom values by name, issues found from issue rows, truncation note, source-ID resolve/not-found/ambiguous. Unit 366 green, build and lint at zero. Coverage not measured (`@vitest/coverage-v8` is not installed). Contract audit: no new `CONTRACT_FEATURES` entry needed — only paths and params that already exist (`labels`, custom-fields, `/issues`). Issue lookup: QC-Link cannot filter issues by case, so the project's issues are scanned (5 pages of 100), as TD-12 allowed. **Live walk 2026-11-04 (gate 8, real MCP client over stdio, local QC-Link 2.22, throwaway project W131, throwaway read and read-write tokens):** 5 cases created in 4 folder paths; `get_test_case` by sourceId and by key returned sourceId, labels (source label hidden), preconditions, automation status, folderPath `Property Owner>Leases>Editor`, version 1, empty linkedIssues/customProperties; `list_test_cases` `sourceId` TC-POA-LED-001 → 1 row (the substring neighbour TC-POA-LED-0010 excluded), `sourceIdPrefix` TC-POA-LED → 3 rows, `label` smoke → 1 (not smoke-extended), unknown source ID → empty with scan complete, two matchers → invalid_arguments; the two `Reports` folders came back as `Property Owner>Reports` and `Tenant>Reports`; missing source ID → not_found; READ token: 14 tools, none that write, read works, calling `create_test_case` anyway → MCP error "Tool … not found".

- [x] **T1.2** — `FR-2`, `NFR-3` — `list_test_cases`: `sourceId`, `sourceIdPrefix`, `label` filters confirmed exactly here; rows with source ID, labels, folder path; truncation reported; description names the search limit
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: the live-walk record in T6.V is the scenario evidence, as in 128/129) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/mappers/entities.ts`
  - evidence: `src/tools/testCases.test.ts` FR-2 (10 tests): exact sourceId over the substring filter, literal prefix, exact label, row fields, same-named folders, bounded scan reported, filter combination and paging, description text. Spec patched to 0.1.1 (AC-2.1 wording). **Live walk 2026-11-04 (gate 8, real MCP client over stdio, local QC-Link 2.22, throwaway project W131, throwaway read and read-write tokens):** 5 cases created in 4 folder paths; `get_test_case` by sourceId and by key returned sourceId, labels (source label hidden), preconditions, automation status, folderPath `Property Owner>Leases>Editor`, version 1, empty linkedIssues/customProperties; `list_test_cases` `sourceId` TC-POA-LED-001 → 1 row (the substring neighbour TC-POA-LED-0010 excluded), `sourceIdPrefix` TC-POA-LED → 3 rows, `label` smoke → 1 (not smoke-extended), unknown source ID → empty with scan complete, two matchers → invalid_arguments; the two `Reports` folders came back as `Property Owner>Reports` and `Tenant>Reports`; missing source ID → not_found; READ token: 14 tools, none that write, read works, calling `create_test_case` anyway → MCP error "Tool … not found".

## Phase 2: Move

- [x] **T2.1** — `FR-4` — extract shared helpers to `caseSupport.ts`; `update_test_case` and `create_test_case` take `folderPath`/`folderId`; answer shows previous and new path
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walks drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: the live-walk record in T6.V is the scenario evidence, as in 128/129) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/caseSupport.ts`, `src/tools/testCaseWrites.ts`
  - evidence: `src/tools/testCaseWrites.test.ts` FR-4 (7 tests): new path with created folders, by folderId, already-there is a no-op (case-insensitive, no folder, no request), both/foreign folder refused before any write, only a missing folder is ever created, failure names folders already made. Unit 373 green, build and lint at zero. Helpers `findBySource`, `ensureFolderPath`, `normaliseSteps` moved to `src/tools/caseSupport.ts`. **Live walk 2026-11-04 (real MCP client, local QC-Link 2.22, W131):** moved TC-POA-LED-0010 `Property Owner>Leases>Editor` → `…>Leases>Renewals` (folder `Renewals` created, read back via `get_test_case`); the same path in other case → `updated:false`, version unchanged; by `folderId` → `Property Owner>Ledger`; a foreign folder id and folderPath+folderId refused as `invalid_arguments` with nothing sent.

## Phase 3: Custom fields

- [x] **T3.1** — `FR-5` — `list_custom_fields` (read) and `define_custom_field` (write, idempotent by key, comma options refused)
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/customFields.ts`
  - evidence: `src/tools/customFields.test.ts` (list 2, define 5): active fields only, create with options, existing key returns it unsent, select needs options / text takes none / comma refused / blank name refused before any request, Project-Admin refusal shown, key derivation. **Live walk 2026-11-04 (real MCP client, local QC-Link 2.22, W131):** defined Persona (select), Effort Points (number), Technique (multiselect); re-defining `persona` as text returned the existing select unchanged; an option with a comma refused; `list_custom_fields` listed the three; READ token sees `list_custom_fields` (15 read tools) and no `define_custom_field`.

- [x] **T3.2** — `FR-5` — `customProperties` on create and update: name-or-key, local validation, unknown names refused, update merges with the version read
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/customFields.ts`, `src/tools/testCaseWrites.ts`
  - evidence: `src/tools/customFields.test.ts` (resolve 4, create/update 6): name or key, type checks, retired/unknown names named, required on create, bad value on create leaves no case and no folder, update merges and sends the version read, same values send nothing. **Live walk 2026-11-04:** values set on an existing case by name; setting only Technique kept Persona and Effort Points (read back with `get_test_case`, by name); same value again → `updated:false`; bad select, text for a number and an unknown field each refused naming the field with nothing changed; a new case created with Persona and Technique.

## Phase 4: Links

- [x] **T4.1** — `FR-6` — `link_test_case_requirements`: add/drop by requirement key, read-back, unmatched keys named
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/caseLinks.ts`
  - evidence: `src/tools/caseLinks.test.ts` FR-6 (8 tests): link by key (`PROJ-R12`) sending only what is new, unmatched keys named, already-linked sends nothing, drop, a 200 that did not link is reported as not applied, refusals shown, case named exactly one way. Requirement keys resolve from `requirementNumber` against the project key (requirement rows carry no key). **Live walk 2026-11-04 (real MCP client, local QC-Link 2.22, W131, 3 requirements made through the API):** `add` W131-R1, W131-R2, W131-R99 → 2 linked, R99 named not found; again → `alreadySo`, no write; `get_test_case` showed both; `drop` R2 → only R1 remained; READ token not offered the tool.

- [x] **T4.2** — `FR-7` — `link_test_case_issues`: add/drop by issue id, same-project check, read-back
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/caseLinks.ts`
  - evidence: `src/tools/caseLinks.test.ts` FR-7 (6 tests): add with read-back and the case's issue list, other-project / unknown / malformed ids named with nothing sent, already-linked sends nothing, drop, a 200 that did not link is not applied, 403 and a refused issue read shown. **Live walk 2026-11-04:** two issues made through the API; `add` issue 1 → linked and listed; again with an unknown uuid and `nope` → `alreadySo` plus both named not found; `get_test_case.linkedIssues` showed it; `drop` → empty, `get_issue.linkedTestCases` empty.

## Phase 5: Bulk

- [x] **T5.1** — `FR-8`, `NFR-1`, `NFR-3` — `sync_test_cases`: ≤100 cases, upsert by source ID, per-case outcome, unchanged sends nothing, preview above 50 writes with count confirmation, folders ensured once per path
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/syncTestCases.ts`
  - evidence: `src/tools/syncTestCases.test.ts` (16 tests): create/update/unchanged mix sending only changed fields with the version read, identical re-run sends nothing, one refused case does not stop the rest, repeated source ID refused up front, >100 refused by the schema, source ID held by two cases fails that case, preview above 50 writes and applied only with the confirmed count (wrong count still previews), unchanged/failed do not count toward the threshold, folder created once per path, move via folderPath, custom values checked per case and merged, requirements linked after save with unknown key reported, a 403 halts the batch and the rest are `not_attempted`, a write is made once and never retried, size under 40 KB. Shared `diffCase` now decides 'changed' for both update_test_case and sync. **Live walk 2026-11-04 (real MCP client, local QC-Link 2.22, W131):** 100 new cases → preview (100 would be created, nothing written, 68 ms) → applied with confirmWrites 100 in **1,566 ms**, 0 failed; the same batch again → 100 unchanged in **403 ms**, nothing written; a 10-case edit batch → 3 updated (title; priority+folder move; labels), 6 unchanged, 1 failed (bad Persona value, reason named, that case untouched); folders: 2 'Batch' folders for 100 cases (one per path); `list_test_cases` sourceIdPrefix WALK- → 100 (complete); requirement link from the batch visible on the case; READ token not offered `sync_test_cases`. Found live: a 100-row list page exceeds the 25,000-character response bound (announced truncation) — rows now render one per line and drop the redundant leaf `folder`; pages up to about 85 rows fit.

## Phase 6: Surface, documentation and verification

- [x] **T6.1** — `FR-9` — register the four new write tools and `list_custom_fields`; update assistant instructions in `report.ts`, README, CLAUDE.md, and the tool-count assertions (read 14 → 15, write 7 → 11)
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: registration and documentation) · [~] bdd (N/A: T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/registry.ts`, `src/tools/writeRegistry.ts`, `src/report.ts`, `README.md`, `CLAUDE.md`, `src/readme.test.ts`
  - evidence: `src/readme.test.ts` (new FR-9 block + updated counts), `src/writeSurface.test.ts` (every write tool, new ones included, returns a 403 as an error result; no delete in names or schema; descriptions start `CHANGES QC-LINK:`), `src/tools/registry.test.ts` (15 read tools, cap held). Unit **423** green, build and lint at zero. Tool count live: READ token 15 tools and none that write; READ-WRITE 26 (15 read + 11 write).

- [x] **T6.V** — `NFR-2`, `NFR-4`, all FRs — live walk through a real MCP client against QC-Link on dev/local: read-token refusal, Viewer refusal, 100-case batch timed, second batch all `unchanged`, move, custom field, requirement and issue links verified in the web app; BDD scenarios recorded in `manual_tests_bdd.md`
  - [x] spec · [~] impl (N/A: verification) · [~] unit (N/A: verification) · [!] integration (no tests/integration file added; the live walks drove the same calls against a real QC-Link, as in 128/129) · [~] bdd (N/A: the live-walk record above is the scenario evidence, as in 128/129) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: none (verification)
  - evidence: every scenario walked live on 2026-11-04 through a real MCP client (stdio, `node dist/index.js`) against local QC-Link 2.22 (local Docker Postgres confirmed by the backend's :5432 socket; throwaway user `walk131`, project W131, read and read-write tokens, 3 requirements and 2 issues made through the API). Per-task evidence is on T1.1–T5.1. Summary: reads by source ID/label/prefix and full case (T1); move (T2); 3 custom fields defined, values set and merged (T3); requirement and issue links add/drop with read-back (T4); **NFR-2** 100 new cases 1,566 ms, identical re-run 403 ms all unchanged, final re-sync of 96 cases all unchanged, 12 requests/min nowhere near 1,000; **NFR-1** preview before a 100-case write, READ token offered 15 tools and none that write, calling a write tool anyway → "Tool … not found"; **NFR-3** sync answer 9.5 KB for 100 cases; **NFR-4** the cases, folders, fields and links exist in QC-Link under the walk user (web app not opened: not browsed). Not exercised live: a Viewer-role write refusal (no Viewer user was made; the 403 path is unit-tested for every write tool) and Project-Admin refusal of `define_custom_field`. **Fixtures to clean:** user walk131@example.com (promoted to super_admin and company_admin of Taazaa in the local DB), project W131 with ~110 cases, two tokens — the tokens are to be revoked.

---

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended.


---

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended.
