# Tasks: Bulk cycle cases and bulk results at scale in the MCP

**Feature**: `150-mcp-bulk-cycle-results` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#79

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` ≥80% on
changed files (vitest) · `integration` tools driven against a real running QC-Link API · `bdd`
scenario in manual_tests_bdd.md · `k6` `[~]` here, no HTTP surface of its own · `e2e` `[~]` always,
no UI · `live` exercised **through a real MCP client** against a running QC-Link (Constitution
Principle V — **required before commit/push**) · `deploy` closed after merge and here means
**release**: a tagged release, installed from the published artifact on a machine that is not your
working tree, smoke-checked through a real MCP client, naming the QC-Link version it needs

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

Tasks marked **[P]** may run in parallel (different files, no shared state).

---

## Phase 1: Result recording at scale

- [x] **T1.1** Chunk `record_test_results` (up to 2,000 results; one cycle read before, one after; stop at the first failed chunk; merge by original index; report recorded, failed, not sent) — `FR-3`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] deploy (gate 9 not pursued for this server, owner ruling 2026-11-04; clean-clone install smoke is the evidence)
  - files: `src/tools/resultWrites.ts`, `src/tools/resultWrites.test.ts`
  - evidence: unit: `npm run test:unit` 840 passed (45 files), 7 new `[150 FR-3]` tests (450 = 3 requests of 200/200/50 and 2 cycle reads, one outcome per result in order; failure in request 2 keeps 200 recorded and lists 250 not_sent; first-request failure is a plain refusal; repeated key refused before sending; closed cycle sends nothing; 200 is one request; 2,001 refused by the schema); `tsc` and `npm run lint` zero warnings. Coverage % not measured: `@vitest/coverage-v8` is not installed in this repo. Live (real stdio MCP client, local QC-Link contract 2.49, 450-case cycle): 450 results in one call recorded 450 (cycle pass 347 / fail 45 / skipped 58), the same 450 re-sent were 450 duplicates with unchanged totals, a repeated key was refused with "Nothing was sent", 2,001 refused at the boundary, and a read token is not offered `record_test_results`. integration left open: no suite under tests/integration was added; the live walk covers it.

- [ ] **T1.2** Scenario for 450 results, chunk failure and re-send in `manual_tests_bdd.md` — `FR-3`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [!] deploy (gate 9 not pursued for this server, owner ruling 2026-11-04; clean-clone install smoke is the evidence)
  - files: `specs/150-mcp-bulk-cycle-results/manual_tests_bdd.md`
  - evidence:

- [ ] **T1.V** Phase verification — `/qc-gate` full run, confirm `FR-3` demonstrably met
  - evidence:

## Phase 2: Add cases by selection

- [x] **T2.1** `select` filters, count-confirmed preview, 1,000 ceiling, closed-cycle refusal on `update_test_cycle_cases` — `FR-2`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] deploy (gate 9 not pursued for this server, owner ruling 2026-11-04; clean-clone install smoke is the evidence)
  - files: `src/tools/cycleCaseWrites.ts`, `src/tools/cycleCaseWrites.test.ts`
  - evidence: unit: 9 `[150 FR-2]` tests (preview writes nothing; confirm with count and fingerprint adds and keeps the cycle's own cases; same count but changed selection refused; above 1,000 refused; closed cycle refused first; nothing/only-present changes nothing; exact label not substring; source filters refused below 2.24; empty select refused); `npm run test:unit` 861 passed; tsc, lint zero. Live (real stdio MCP client, local QC-Link 2.49): cycle of 10 cases, `select {status: draft}` previewed 440 to add with a fingerprint and changed nothing; a wrong count was refused with changedSincePreview; the right count and fingerprint added them (cycle 450); repeating said the cycle already holds the set. Integration left open (live walk covers it); coverage % not measured, no provider installed.

- [ ] **T2.V** Phase verification — `/qc-gate` full run, confirm `FR-2` demonstrably met
  - evidence:

## Phase 3: Bulk status by filter

- [x] **T3.1** New write tool `set_cycle_results_by_filter` (preview, confirm by count, skip recorded unless `includeRecorded`, refuse closed cycle, surface automated-row refusal); registry cap 17 to 18 — `FR-4`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] deploy (gate 9 not pursued for this server, owner ruling 2026-11-04; clean-clone install smoke is the evidence)
  - files: `src/tools/cycleBulkStatus.ts`, `src/tools/writeRegistry.ts`, tests
  - evidence: unit: 10 `[150 FR-4]` tests (preview, confirm applies exactly the matched ids with notes, recorded cases left alone unless includeRecorded, closed cycle, nothing matched, above 1,000 refused, automated rows never included and counted, changed set refused, blocked below 2.30 and unknown folder refused, bad status refused at the schema); write registry cap 17 to 18 with README and CLAUDE.md counts; unit 861 passed; tsc, lint zero. Live (real stdio MCP client, local QC-Link 2.49): a 40-case cycle previewed 40 matches, a wrong count was refused, the confirmed call set skipped on 40 with cycle totals skipped 40 / not_executed 0, a repeat found nothing unrun (40 already recorded left alone), and after closing the cycle the tool was refused by name (closed_cycle). Integration left open; coverage % not measured.

- [ ] **T3.V** Phase verification — `/qc-gate` full run, confirm `FR-4` demonstrably met
  - evidence:

## Phase 4: Many-keys lookup (after the backend half merges)

- [ ] **T4.1** Contract entry `testCaseKeysBatch`, `resolveCaseKeys` uses one request when supported, per-key path otherwise, oversize refusal on old servers — `FR-1`, `NFR-1`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [!] deploy (gate 9 not pursued for this server, owner ruling 2026-11-04; clean-clone install smoke is the evidence)
  - files: `src/client/version.ts`, `src/tools/cycleCaseWrites.ts`, tests
  - evidence:

- [ ] **T4.V** Phase verification — `/qc-gate` full run, confirm `FR-1` demonstrably met
  - evidence:

---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T4.1, T4.V |
| FR-2 | T2.1, T2.V |
| FR-3 | T1.1, T1.2, T1.V |
| FR-4 | T3.1, T3.V |
| NFR-1 | T1.1, T4.1 |
| NFR-2 | T1.1, T2.1, T3.1 |

## Status

Not started. Phases 1 to 3 need no backend change; Phase 4 waits for backend 150.
