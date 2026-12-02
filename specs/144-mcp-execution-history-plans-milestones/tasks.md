# Tasks: Execution history, test plans and milestone testing in the MCP (0.2.0)

**Feature**: `144-mcp-execution-history-plans-milestones` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: MyTestBase/qc-link-mcp#TBD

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

## Phase 1: blocked results and the contract table

- [ ] **T1.1** Add the seven `CONTRACT_FEATURES` entries, their labels and `NEWEST_USED_CONTRACT` 2.47; unit tests for `supportsFeature`/`missingFeatures` — `FR-6`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/client/version.ts`, `src/client/version.test.ts`
  - evidence:

- [ ] **T1.2** `blocked` on `record_test_results`: gate on 2.30, refuse locally below it, report recorded/updated/duplicate/conflict and the blocked total — `FR-1`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/resultWrites.ts`, `src/tools/resultWrites.test.ts`
  - evidence:

- [ ] **T1.V** Phase verification — `/qc-gate` full run, confirm `FR-1`, `FR-6` (contract part) demonstrably met
  - evidence:

## Phase 2: read tools

- [ ] **T2.1 [P]** `get_execution_history`: case across cycles, attempts in a cycle, change log of one attempt; paging; refused below 2.31 — `FR-2`, `NFR-1`, `NFR-2`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/executionHistory.ts`, `src/tools/executionHistory.test.ts`, `src/mappers/entities.ts`
  - evidence:

- [ ] **T2.2 [P]** `list_test_plans` and `get_test_plan` (detail, rollup, scope, units options); refused below 2.36, options below 2.40 — `FR-3`, `NFR-1`, `NFR-2`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/testPlans.ts`, `src/tools/testPlans.test.ts`, `src/mappers/entities.ts`
  - evidence:

- [ ] **T2.3 [P]** `get_milestone_testing`; `list_test_cycles` plan/build/milestone filters; plan, build and blocked count on a cycle read — `FR-4`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/milestoneTesting.ts`, `src/tools/testCycles.ts`, `src/mappers/entities.ts`, and their tests
  - evidence:

- [ ] **T2.4 [P]** Server-side filters and sort on `list_issues` and `list_requirements`; refused by name below 2.47 — `FR-5`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/issues.ts`, `src/tools/requirements.ts`, and their tests
  - evidence:

- [ ] **T2.V** Phase verification — `/qc-gate` full run, confirm `FR-2`..`FR-5` demonstrably met
  - evidence:

## Phase 3: registry, docs, release

- [ ] **T3.1** Raise `MAX_DEFAULT_TOOLS` to 21, register the three new tool files, extend the secrecy tests, update the README (tool table §6, contract line, what's new) and bump to 0.2.0 — `FR-6`, `NFR-1`, `NFR-3`
  - [ ] spec · [ ] impl · [ ] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/tools/registry.ts`, `src/tools/registry.test.ts`, `src/client/secrecy.test.ts`, `src/readme.test.ts`, `README.md`, `package.json`
  - evidence:

- [ ] **T3.V** Phase verification — full gate run; live walk through a real MCP client on a QC-Link at 2.47+; 2.28 stub shows no regression; release 0.2.0 to npm
  - evidence:

---

## Requirement coverage

Every requirement in the spec appears against at least one task. Orphans are spec or plan defects.

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.2, T1.V |
| FR-2 | T2.1, T2.V |
| FR-3 | T2.2, T2.V |
| FR-4 | T2.3, T2.V |
| FR-5 | T2.4, T2.V |
| FR-6 | T1.1, T3.1, T3.V |
| NFR-1 | T2.1, T2.2, T3.1 |
| NFR-2 | T2.1, T2.2 |
| NFR-3 | T3.1, T3.V |

## Status

Derived from the checkboxes above, never asserted (Constitution, Principle VIII).
