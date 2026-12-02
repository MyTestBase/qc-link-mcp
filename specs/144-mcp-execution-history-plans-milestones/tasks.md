# Tasks: Execution history, test plans and milestone testing in the MCP (0.2.0)

**Feature**: `144-mcp-execution-history-plans-milestones` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: MyTestBase/qc-link-mcp#5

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
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/client/version.ts`, `src/client/version.test.ts`
  - evidence: unit: `src/tools/feature144.test.ts` (each of the seven capabilities turns on at its contract and not before; a 2.28 QC-Link lists nothing as unavailable); `NEWEST_USED_CONTRACT` 2.47; lint zero warnings

- [ ] **T1.2** `blocked` on `record_test_results`: gate on 2.30, refuse locally below it, report recorded/updated/duplicate/conflict and the blocked total — `FR-1`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/resultWrites.ts`, `src/tools/resultWrites.test.ts`
  - evidence: unit: `feature144.test.ts` and `resultWrites.test.ts` — blocked sent on 2.30, updated carries `supersededExecutionId`/`existingStatus`/`sentStatus`, cycle counts include blocked, refused locally below 2.30 naming the contract, conflict is a problem, a closed cycle is still refused first

- [x] **T1.V** Phase verification — `/qc-gate` full run, confirm `FR-1`, `FR-6` (contract part) demonstrably met
  - evidence: unit 831/831, lint, typecheck, build; live walk owed (see T3.V)

## Phase 2: read tools

- [ ] **T2.1 [P]** `get_execution_history`: case across cycles, attempts in a cycle, change log of one attempt; paging; refused below 2.31 — `FR-2`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/executionHistory.ts`, `src/tools/executionHistory.test.ts`, `src/mappers/entities.ts`
  - evidence: unit: `executionHistory.test.ts` (10) — both ways of asking, filters at QC-Link, plan/build need 2.38, change log drops the token id, paging, refusals

- [ ] **T2.2 [P]** `list_test_plans` and `get_test_plan` (detail, rollup, scope, units options); refused below 2.36, options below 2.40 — `FR-3`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/testPlans.ts`, `src/tools/testPlans.test.ts`, `src/mappers/entities.ts`
  - evidence: unit: `testPlans.test.ts` — list, detail, rollup, scope and units paging/filters, 2.36 / 2.40 refusals, a refused section is surfaced

- [ ] **T2.3 [P]** `get_milestone_testing`; `list_test_cycles` plan/build/milestone filters; plan, build and blocked count on a cycle read — `FR-4`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/milestoneTesting.ts`, `src/tools/testCycles.ts`, `src/mappers/entities.ts`, and their tests
  - evidence: unit: `testPlans.test.ts` (milestone) and `feature144.test.ts` (cycle filters and fields; below-contract refusals; nothing new sent without them)

- [ ] **T2.4 [P]** Server-side filters and sort on `list_issues` and `list_requirements`; refused by name below 2.47 — `FR-5`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/issues.ts`, `src/tools/requirements.ts`, and their tests
  - evidence: unit: `feature144.test.ts` — issue severity/sort and the nine requirement filters sent to QC-Link; refused by name below 2.47; calls without them unchanged

- [x] **T2.V** Phase verification — `/qc-gate` full run, confirm `FR-2`..`FR-5` demonstrably met
  - evidence: unit 831/831, lint, typecheck, build; live walk owed (see T3.V)

## Phase 3: registry, docs, release

- [ ] **T3.1** Raise `MAX_DEFAULT_TOOLS` to 21, register the three new tool files, extend the secrecy tests, update the README (tool table §6, contract line, what's new) and bump to 0.2.0 — `FR-6`, `NFR-1`, `NFR-3`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a QC-Link on 2.47; the live walk covers it) · [~] bdd (N/A: no manual_tests_bdd.md yet; the §3 scenarios are walked in the owed live walk) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (local QC-Link on contract 2.48, 2026-12-02; see T3.V) · [!] deploy (the 0.2.0 npm release is owed; the npm account is suspended until 2026-12-05)
  - files: `src/tools/registry.ts`, `src/tools/registry.test.ts`, `src/client/secrecy.test.ts`, `src/readme.test.ts`, `README.md`, `package.json`
  - evidence: registry cap 21 (write cap 17), README tool table and "What you can ask it", CLAUDE.md counts, package 0.2.0; unit 831/831, lint zero warnings, typecheck and build green

- [ ] **T3.V** Phase verification — full gate run; live walk through a real MCP client on a QC-Link at 2.47+; 2.28 stub shows no regression; release 0.2.0 to npm
  - evidence: STUB WALK 2026-12-02 (not a live QC-Link): the built server driven through an MCP client over an in-memory transport with the real HTTP client against a local stub on contract 2.47 — 38 tools offered; `get_execution_history`, `get_test_plan` (rollup), `get_milestone_testing` and `list_issues` (severity, sort) answered and sent the expected requests; the stub's `recordedByTokenId` never appeared in output; `record_test_results` with `blocked` recorded and showed `blocked: 1` in the cycle counts. On a 2.28 stub every new tool and `blocked` were refused by name with the contract needed. A read-only token was offered 21 tools and no write tool. LIVE WALK 2026-12-02 against the local backend (qc-link-backend, contract 2.48, local Docker Postgres after running the pending 141/142 migrations) through a real stdio MCP client on `dist/index.js` with a read-write and a read token: 24/24 checks passed — blocked recorded as updated with the superseded attempt, resend duplicate, cycle counts include blocked; case history (2 attempts, current = blocked, filters, attempts in a cycle, change log, no token id); plan list/detail/rollup (blocked 1, failed 1)/scope/units and unit status filter; milestone testing; cycle list by plan+milestone; issue and requirement server filters accepted; an invalid id reported as QC-Link refuses it; a read token offered 21 tools and no write tool. The walk found one bug, fixed in 144 amendment (`fix/145-blocked-match-shape`): QC-Link returns the superseded-attempt detail in `results[i].matches[]`, not a single `match`, so it was dropped; now read from both. STILL OWED: the 0.2.0 npm release (account suspended until 2026-12-05); a walk on dev/QA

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
