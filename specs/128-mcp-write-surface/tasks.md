# Tasks: MCP Write Surface — cycles, results and cases

**Feature**: `128-mcp-write-surface` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#36

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero · `unit` vitest over `src/` ·
`integration` tools against a **real** QC-Link · `bdd` · `k6` · `e2e` · `live` through a **real MCP
client** (required before commit/push) · `deploy` release: tagged, installed from the published
artifact, smoke-checked

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

---

## Phase 1: Client and gating

- [x] **T1.1** — `FR-1`, `FR-6` — `QcLinkWriteClient` (post/put only, write guard first, one attempt), `invalid_request` failure kind with QC-Link's field errors
  - [x] spec · [x] impl · [x] unit · [!] integration (no `tests/integration` file added for writes; the live walk drove the same calls against a real QC-Link) · [~] bdd (N/A: covered by T4.V) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-11-02 walk, T4.V) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/QcLinkWriteClient.ts`, `src/client/QcLinkClient.ts`, `src/client/errors.ts`
  - evidence: `src/client/QcLinkWriteClient.test.ts` 9 tests — read token refused with no request, one attempt on 429, unknown-outcome wording, field errors named, token never in a failure, no delete method, base client still GET-only.

- [x] **T1.2** — `FR-1`, `NFR-1` — Write registry, server wiring, read-write line in the assistant's instructions
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/writeRegistry.ts`, `src/server.ts`, `src/report.ts`, `src/tools/types.ts`
  - evidence: `src/writeSurface.test.ts` through a real MCP `Client`: no write client → exactly the 14 read tools; with one → 18; every write tool's 403 is `isError: true`; no delete anywhere; every write description starts `CHANGES QC-LINK`.

## Phase 2: Cycles and results

- [x] **T2.1 [P]** — `FR-2` — `create_test_cycle`
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/cycleWrites.ts`
  - evidence: `src/tools/cycleWrites.test.ts` 11 tests (AC-2.1–2.6, key lookup below contract 2.9 refused by name).

- [x] **T2.2 [P]** — `FR-3` — `record_test_results`
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/resultWrites.ts`
  - evidence: `src/tools/resultWrites.test.ts` 9 tests (AC-3.1–3.7, positions kept when `blocked` items are held back).

## Phase 3: Cases

- [x] **T3.1 [P]** — `FR-4` — `create_test_case`
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCaseWrites.ts`
  - evidence: `src/tools/testCaseWrites.test.ts` — folder path ensured case-insensitively, source ID idempotent, the substring-filter trap (`TC-ACH-001` vs `TC-ACH-0010`) tested.

- [x] **T3.2 [P]** — `FR-5` — `update_test_case`
  - [x] spec · [x] impl · [x] unit · [!] integration (as T1.1) · [~] bdd (N/A: T4.V) · [~] k6 (N/A: no HTTP surface) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCaseWrites.ts`
  - evidence: same file, 8 tests — only named fields sent with the version read, no-op writes nothing, deprecate retires, source label survives a label replace, stale edit refused.

## Phase 4: Documentation and verification

- [x] **T4.1** — `FR-7` — README "Writing to QC-Link" with the `innago-functional-cases` mapping; CLAUDE.md status
  - [x] spec · [x] impl · [x] unit (`src/readme.test.ts`: the message table is still verbatim in source) · [~] integration (N/A: documentation) · [~] bdd (N/A: documentation) · [~] k6 (N/A: documentation) · [~] e2e (N/A: documentation) · [x] live (the README's workflow and field mapping are what the T4.V walk executed) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `CLAUDE.md`

- [x] **T4.V** Feature verification — walked through a real MCP stdio client against local QC-Link (contract 2.21) on project `innago-local`, account vishal.tyagi@taazaa.com
  - evidence (2026-11-02): build clean · lint 0 warnings · unit 295/295 · `spec:validate` PASS.
    - **FR-1**: a read token → 14 tools, none that write, startup says "read only"; a read-write token → 18 tools (4 write), startup says "14 read tools and 4 write tools".
    - **FR-4**: three real cases from `innago-functional-cases` (`TC-ADM-0300`–`0302`, `personas/admin/credit-and-tax/credit-reporting-status.md`) created as INLOC-1…3 with the folders `admin › credit-and-tax › credit-reporting-status` created once; the same source ID again → `alreadyExists`, project still 4 cases. `get_test_case` by key returns the steps.
    - **FR-5**: priority medium→high by source ID (`changed: [priority]`, version 1); the same again → `updated: false`, no version; steps changed by key (version 2); status → deprecated.
    - **FR-2**: cycle from three keys plus an unknown one → created with 3 cases, `notFound: [INLOC-9999]`, dates defaulted; folder selection → **preview only** (3 cases, the deprecated one excluded, nothing created), then created on `confirmCaseCount: 3`.
    - **FR-3**: pass, fail with notes, `blocked`, unknown key → `INLOC-1`/`INLOC-2` updated, `INLOC-3` `rejected` ("blocked is not an outcome QC-Link has"), `INLOC-9999` `unmatched`, `partial: true`; re-sent → 2 duplicates, counts unchanged; `get_test_cycle` and QC-Link's own totals agree (1 pass, 1 fail, 1 not executed); executions show origin `manual_assistant` and executor Vishal Tyagi.
    - **NFR-2**: 82 results in one call 81 ms, the same again 36 ms (82 duplicates) — counts 63/9/10 match what was sent. The full 200-per-call figure was not reached: 200 cases could not be created in the run because the token's own limit stopped creation at 82 (see below).
    - **Negative / refusal paths**: unknown project → `not_found` (`isError`); update of an unknown key → `not_found`; key + source ID together → `invalid_arguments`; results into a nonexistent cycle → `not_found`; empty cycle selection → `invalid_arguments`; QC-Link's own answer to a read token's POST → 403 `TOKEN_READ_ONLY`. A 200-case creation loop hit QC-Link's per-token limit and the tool answered `rate_limited` with the wait (37 s) and did not retry.
    - **Not walked**: a Viewer or another-company role (no such account on the local instance; QC-Link's refusal handling is unit-tested for 403/404/409); the full 600-result timing against dev.
  - tokens used were created for the walk and revoked afterwards.

---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1, T1.2 |
| FR-2 | T2.1 |
| FR-3 | T2.2 |
| FR-4 | T3.1 |
| FR-5 | T3.2 |
| FR-6 | T1.1 |
| FR-7 | T4.1 |
| NFR-1 | T1.2, T4.V |
| NFR-2 | T4.V |
| NFR-3 | T4.V |

No orphans: every FR and NFR is claimed by a task, and every task cites a requirement.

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
