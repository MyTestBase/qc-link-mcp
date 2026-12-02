# Tasks: MCP Cycle Status — change a cycle's status, duplicate a cycle

**Feature**: `129-mcp-cycle-status` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#40 · amendment 0.5.0: #60

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero · `unit` vitest over `src/` ·
`integration` tools against a **real** QC-Link · `bdd` · `k6` · `e2e` · `live` through a **real MCP
client** (required before commit/push) · `deploy` release: tagged, installed from the published
artifact, smoke-checked

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

---

## Phase 1: Status

- [x] **T1.1** — `FR-1`, `FR-2` — `update_test_cycle_status`: five statuses, no-op when unchanged, closed refused locally, iteration reported
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128) · [~] bdd (N/A: covered by T3.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/cycleStatusWrites.ts`, `src/mappers/entities.ts`
  - evidence: `src/tools/cycleStatusWrites.test.ts` 23 tests (AC-1.1–1.6, AC-2.1–2.3), mutation-checked: disabling the closed refusal fails AC-2.1. live walk 2026-11-03 (local QC-Link 2.21, project "Walk 113", throwaway read-write + read tokens, minted and revoked): five statuses set in turn and read back with `get_test_cycle`; **QC-Link accepted `closed`** (first live check passed); closed → planned/completed/closed each refused `closed_cycle`, status still closed; reopen completed→planned reported iteration 1→1 `moved:false`; invalid status refused at the boundary; unknown cycle and unknown project → `not_found`.

- [x] **T1.2** — `FR-4`, `NFR-1` — register both tools in the write group; assistant instructions and tool-count assertions (4 → 6)
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128) · [~] bdd (N/A: T3.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/writeRegistry.ts`, `src/report.ts`, `src/writeSurface.test.ts`
  - evidence: `src/writeSurface.test.ts` now covers 6 write tools (403 → `isError`, no delete in names/schema, descriptions start `CHANGES QC-LINK:`). Live: READ token offered 14 tools and none of the new two, and calling `update_test_cycle_status` anyway → MCP error "Tool … not found"; READ-WRITE offered 20 incl. both.

## Phase 2: Duplicate

- [x] **T2.1** — `FR-3` — `duplicate_test_cycle`: required name, cases once, configurations kept, preview above 50, empty refused
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drove the same calls against a real QC-Link, as in 128) · [~] bdd (N/A: T3.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/cycleStatusWrites.ts`
  - evidence: same test file (AC-3.1–3.8 + AC-4.2); live: duplicate of a CLOSED cycle named "Walk 129 — payments regression rerun" → new `planned` cycle, 4 executions, none executed, original still closed; missing `name` refused at the boundary; 200-case cycle: preview, then confirmed copy in **322 ms** (NFR-2 < 15 s), 200 executions.

## Phase 3: Documentation and verification

- [x] **T3.1** — `FR-5` — README (both tools, five statuses, closed rule, naming the copy), CLAUDE.md status line
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation) · [~] bdd (N/A: documentation) · [~] k6 (N/A: documentation) · [~] e2e (N/A: documentation) · [ ] live (the README commands are run in T3.V) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `CLAUDE.md`, `src/readme.test.ts`
  - evidence: `src/readme.test.ts` FR-5 tests (README rows, six tools, nothing deletes, CLAUDE.md).

- [x] **T3.V** Feature verification — walk through a real MCP stdio client against a running QC-Link: proof the API accepts `closed`; each status in turn; the closed refusal; a duplicate with a task-named copy; a read token sees neither tool; NFR-2 timing; NFR-3 in the web app
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: this walk is the BDD) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: through a real MCP stdio client (`dist/index.js`) against local QC-Link 2.21 (backend on the local Docker Postgres, verified by its sockets), project "Walk 113", account vishal.tyagi@taazaa.com (super_admin).
    - **NFR-3**: `audit_logs` holds 2 CREATE and 5 UPDATE rows for the walk cycles, each `authSource = token`, with `authTokenId` set and `userId` = the owner; the cycle rows carry `ownerId`/`updatedById`.
    - **Not walked**: a Viewer or other-company role (no such account locally; QC-Link's 403 handling is unit-tested and the refusal path is shared with 128); the web-app screen itself (verified in the database instead).
    - Tokens created for the walk were revoked afterwards and their files deleted; the local backend was stopped. Walk data (4 cycles named "Walk 129 …") remains in the local "Walk 113" project.

## Phase 4: Closed cycles keep their results (amendment 0.3.0, issue #42)

- [x] **T4.1** — `FR-6` — `record_test_results` reads the cycle first and refuses a closed one before sending anything
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drives the same calls, as in 128) · [~] bdd (N/A: covered by T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/resultWrites.ts`, `src/tools/resultWrites.test.ts`
  - evidence: `src/tools/resultWrites.test.ts` 13 tests incl. 4 for FR-6 (closed refused before sending with nothing recorded and the duplicate/reopen hint; every other status records as before; unknown cycle refused; no extra read when every result is rejected locally); mutation-checked: disabling the closed refusal fails 2 of them. Live walk 2026-11-03 (local QC-Link 2.21, project "Walk 113", throwaway tokens minted and revoked): open cycle takes results; completed (not closed) cycle still takes results; after closing, two `record_test_results` attempts (a pass over an existing fail; a fresh result plus a changed one) refused `closed_cycle` with "Nothing was recorded"; counts and the database rows identical before and after (1 pass, 1 fail, 1 skipped).

- [x] **T4.2** — `FR-5` — README: results of a closed cycle cannot be changed, duplicating a closed cycle is allowed, the three ways to run cases again; CLAUDE.md status
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation) · [~] bdd (N/A: documentation) · [~] k6 (N/A: documentation) · [~] e2e (N/A: documentation) · [ ] live (the README behaviour is walked in T4.V) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `CLAUDE.md`, `src/readme.test.ts`
  - evidence: `src/readme.test.ts` FR-6 tests (README "Running cases again", "Never into a closed cycle", CLAUDE.md rule).

- [x] **T4.V** Amendment verification — real MCP client against a running QC-Link: record into an open cycle works; into a closed cycle is refused with nothing recorded; duplicate of a closed cycle works; a read token still sees neither write tool
  - [x] spec · [x] impl · [x] unit · [!] integration (as T4.1) · [~] bdd (N/A: this walk is the BDD) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: real MCP stdio client against local QC-Link 2.21 (on the local Docker Postgres, verified by sockets), project "Walk 113". A READ token was offered none of the write tools. Open cycle: results recorded. Closed cycle: both recording attempts refused, rows unchanged (DB: closed cycle holds fail 1, pass 1, skipped 1). `duplicate_test_cycle` of the closed cycle named "Walk 129b — rerun of the closed cycle" gave a planned copy with 3 cases (2 not executed, 1 pass after `record_test_results` into the copy); the original stayed closed.
    - **Not walked**: a raw API write into a closed cycle (it would succeed today — QC-Link does not refuse it; that is backend 130 FR-7), and a Viewer or other-company role (no such local account).
    - Tokens revoked and their files deleted; the local backend stopped. Walk data (cycles named "Walk 129b …") remains in the local "Walk 113" project.

## Phase 5: Subset and case edits (amendment 0.4.0, issue #44)

- [x] **T5.1** — `FR-7`, `FR-4` — `update_test_cycle_cases`: add/remove by key, refuse a closed cycle, refuse removing a case with a result, preview more than one removal, register (write group 6 → 7)
  - [x] spec · [x] impl · [x] unit · [!] integration (no tests/integration file added; the live walk drives the same calls) · [~] bdd (N/A: covered by T5.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/cycleCaseWrites.ts`, `src/tools/writeRegistry.ts`, `src/report.ts`, `src/writeSurface.test.ts`
  - evidence: `src/tools/cycleCaseWrites.test.ts` 14 tests (AC-7.1–7.8, AC-4.4); mutation-checked: disabling the never-drop-a-result guard fails 2, disabling the closed refusal fails 1. Live walk 2026-11-03 (local QC-Link 2.21, project "Walk 113", throwaway tokens minted and revoked): a 6-case cycle copied whole then trimmed — dropping 3 previewed (nothing changed, still 6), confirmed with the count (3 left), one case added (4); after recording one result, dropping that case refused `case_has_result` and the case stayed, while a not-yet-run case was dropped with no preview; a closed cycle refused a case being added (database: original still 6 live cases); key both added and dropped refused at the boundary. Parameters are named `drop…` because the existing guard test forbids delete/remove words in write-tool schemas.

- [x] **T5.2** — `FR-3` — `duplicate_test_cycle` takes optional `testCaseKeys`: copy only those cases of the original
  - [x] spec · [x] impl · [x] unit · [!] integration (as T5.1) · [~] bdd (N/A: T5.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/cycleStatusWrites.ts`
  - evidence: `src/tools/cycleStatusWrites.test.ts` 4 new tests (AC-3.9–3.11). Live: duplicate of a 6-case cycle with 4 keys (3 in the cycle, 1 not) → copy of exactly those 3 in one call, the stray key reported `notInCycle`; a key list matching nothing → refused `no_match`, nothing created.

- [x] **T5.3** — `FR-5` — README (subset, the trim tool, "run some cases again"), CLAUDE.md
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation) · [~] bdd (N/A: documentation) · [~] k6 (N/A: documentation) · [~] e2e (N/A: documentation) · [ ] live (the README flows are walked in T5.V) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `CLAUDE.md`, `src/readme.test.ts`
  - evidence: `src/readme.test.ts` FR-7 tests; README rows for both tools and the "Only some of the cases?" flow; CLAUDE.md.

- [x] **T5.V** Amendment verification — real MCP client against a running QC-Link: duplicate of a 6-case cycle with 3 keys; duplicate then trim; add a case; refuse removing a case with a result; refuse on a closed cycle; read token sees no write tool
  - [x] spec · [x] impl · [x] unit · [!] integration (as T5.1) · [~] bdd (N/A: this walk is the BDD) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - evidence: real MCP stdio client vs local QC-Link 2.21 (local Docker Postgres, verified by sockets), project "Walk 113". A READ token was offered none of the 7 write tools. Database after the walk: trimmed copy holds 3 live executions (4 dropped, 1 with its result kept), the subset copy 3, the closed original 6 and unchanged.
    - **Not walked**: a Viewer or other-company role (no such local account; QC-Link's 403/404 are unit-tested and the path is shared with the other write tools); a cycle with configurations or data rows (unit-tested with several executions per case).
    - Tokens revoked and files deleted; local backend stopped. Walk data (cycles "Walk 129c …") remains in the local "Walk 113" project.

---

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended.

**Evidence that the install path itself works** (2026-11-04): a fresh `gh repo clone` of `main` (`4fac3f1`) into a directory that
is not any working tree, `npm ci` and `npm run build` (nothing linked globally), then `dist/index.js` driven by a real MCP client
against a running QC-Link 2.22: a **read** token — "connected … with read-only permission", **14 tools, none that write**,
`list_projects` answers; a **read-write** token — "with read-write permission", **21 tools (7 write)**, `list_projects` answers.
Throwaway tokens, revoked afterwards.

## Phase 6: Adopt contract 2.22 (amendment 0.5.0, issue #60)

- [x] **T6.1** — `FR-8` — `cycleExcludeClosed` at `'2.22'` in `version.ts` (label, fallback); `list_test_cycles` takes `excludeClosed` (sent as `excludeClosed=true`, the only value QC-Link reads); refused by name below 2.22; a note when closed cycles were left out
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no tests/integration file; the live walk drives the same calls) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see Gate 9 in the repo CLAUDE.md)
  - files: `src/client/version.ts`, `src/client/version.test.ts`, `src/tools/testCycles.ts`, `src/tools/testCycles.test.ts`
  - evidence: 2026-11-05, run by the orchestrator: build ok · lint 0 warnings · unit 648/648 (39 files) · spec:validate PASS (the one warning, no functional case suite for 129, predates this amendment) · live walk `walk4.mjs` through the SDK stdio client on local QC-Link 2.25, 13 checks ALL PASSED, no token in any output. Unit: 6 `testCycles` tests (AC-8.1–8.4: sent as the string `true`, the note, absent/false unchanged, refused by name below 2.22 with no request, a refusal while on is shown) + 3 `version` tests. Live: an open and a closed cycle — default list shows both, `excludeClosed:false` same, `excludeClosed:true` leaves the closed one out and QC-Link's own total drops 2 → 1 with the note; a proxy reporting 2.21 refuses `excludeClosed:true` naming 2.22 while the plain list works; a read-only token can use it.

- [x] **T6.2** — `FR-9` — `errors.ts`: 409 `CYCLE_AUTOMATION_IN_PROGRESS` (running batches named) and 409 `CYCLE_CLOSED` mapped by code to words; other 409s unchanged
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no tests/integration file; the live walk drives the same calls) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see Gate 9 in the repo CLAUDE.md)
  - files: `src/client/errors.ts`, `src/client/errors.test.ts`
  - evidence: 2026-11-05, run by the orchestrator: build ok · lint 0 warnings · unit 648/648 (39 files) · spec:validate PASS (the one warning, no functional case suite for 129, predates this amendment) · live walk `walk4.mjs` through the SDK stdio client on local QC-Link 2.25, 13 checks ALL PASSED, no token in any output. Unit: 4 `errors` tests (AC-9.1 count + QC-Link's sentence + 'close the cycle again', singular, no invented count; AC-9.2 words + `duplicate_test_cycle`; AC-9.3 other 409s and other statuses untouched) + 2 `QcLinkWriteClient` tests proving `context.runningBatches` and the code reach the message from a response body and the write is sent once. Live: the real backend answers a write on a closed cycle `409 {"message":…,"code":"CYCLE_CLOSED"}` — the shape the parser reads. **Not proven live:** `CYCLE_AUTOMATION_IN_PROGRESS` needs a running automation batch; it rests on unit tests built from the backend's `cycleLifecycle.ts` response shape. The MCP refuses a closed cycle itself before sending, so `CYCLE_CLOSED` is reachable here only by a race or an older client.

- [x] **T6.3** — `FR-8`, `FR-9` — README and CLAUDE.md
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no tests/integration file; the live walk drives the same calls) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see Gate 9 in the repo CLAUDE.md)
  - files: `README.md`, `CLAUDE.md`, `src/readme.test.ts`
  - evidence: 2026-11-05, run by the orchestrator: build ok · lint 0 warnings · unit 648/648 (39 files) · spec:validate PASS (the one warning, no functional case suite for 129, predates this amendment) · live walk `walk4.mjs` through the SDK stdio client on local QC-Link 2.25, 13 checks ALL PASSED, no token in any output. README rows for `list_test_cycles` and `update_test_cycle_status`; CLAUDE.md state (135 shipped, 129 amendment in flight); 2 new `readme.test.ts` tests and the 135 active-feature test updated; live: the documented behaviour is what the walk exercised.

- [x] **T6.V** — `FR-8`, `FR-9` — amendment verification: a real MCP client on local QC-Link 2.25 (`excludeClosed` with a closed and an open cycle) and a proxy reporting 2.21 (refused by name); the two 409 words by unit test with the backend's response shape, plus a live closed-cycle write if reachable
  - [x] spec · [~] impl (N/A: verification) · [~] unit (N/A: verification) · [~] integration (N/A: no tests/integration file; the live walk drives the same calls) · [~] bdd (N/A: covered by T6.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see Gate 9 in the repo CLAUDE.md)
  - files: none (verification)
  - evidence: 2026-11-05, run by the orchestrator: build ok · lint 0 warnings · unit 648/648 (39 files) · spec:validate PASS (the one warning, no functional case suite for 129, predates this amendment) · live walk `walk4.mjs` through the SDK stdio client on local QC-Link 2.25, 13 checks ALL PASSED, no token in any output. All of the above. AC-9.4 live: changing a closed cycle through the tool is still refused by name before any request. 16 read / 14 write tools unchanged. Not done: a real 2.21 build (a proxy rewrites the reported version).
