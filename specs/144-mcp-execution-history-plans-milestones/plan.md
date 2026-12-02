# Implementation Plan: Execution history, test plans and milestone testing in the MCP (0.2.0)

**Feature**: `144-mcp-execution-history-plans-milestones` · **Spec**: [spec.md](./spec.md) — `Draft`
**Branch**: `feat/144-mcp-execution-history-plans-milestones` · **Issue**: MyTestBase/qc-link-mcp#5 · **Sibling**: none

## Constitution check

- [ ] Spec is `Approved`, every FR has a mechanically checkable AC (blocked on approval)
- [x] No database access; the server calls the REST API only
- [x] Access is exactly the user's: the same token reads the same project; no new scope
- [x] A refusal is shown as received; an unsupported contract is refused by name, never ignored
- [x] No new write tool; the only write change (`blocked`) is gated and refused locally below 2.30
- [x] Tool-count caps are raised deliberately and enforced by test

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | qc-link-mcp only |
| New dependencies | none |
| Requires QC-Link | per tool: 2.30 (blocked), 2.31 (history), 2.36 (plans), 2.38 (build filters), 2.40 (rollup/scope/units), 2.42 (milestone), 2.47 (issue/requirement filters) |
| Rollback | revert the PR; no data written by the server |

## Architecture

- `src/client/version.ts`: seven `CONTRACT_FEATURES` entries (`resultBlocked` 2.30, `executionHistory` 2.31,
  `testPlans` 2.36, `buildFilters` 2.38, `planRollup` 2.40, `milestoneTesting` 2.42, `listServerFilters` 2.47),
  labels, `NEWEST_USED_CONTRACT = '2.47'`. All seven are in `FALLS_BACK` (each refuses by name when used, so startup does not list them as unavailable and a 2.28 QC-Link starts exactly as before, NFR-3).
- New read tools in `src/tools/`: `executionHistory.ts`, `testPlans.ts`, `milestoneTesting.ts`, each with a
  mapper in `src/mappers/entities.ts`; registered in `registry.ts` (`MAX_DEFAULT_TOOLS` 21).
- `resultWrites.ts`: `OUTCOMES` gains `blocked`, gated by `supports('resultBlocked')`; the answer mapper reads the 2.30 per-item outcomes (`recorded`, `updated` with `supersededExecutionId`, `duplicate`, `conflict`) and `summary.blocked`.
- `testCycles.ts`, `issues.ts`, `requirements.ts`: new optional filters, each gated and refused by name below its contract.
- README: tool table (§6), contract line, and a "what's new" note; `package.json` 0.2.0.

## Phases

### Phase 1 — blocked results and the contract table
- T1.1 Contract entries, labels, `NEWEST_USED_CONTRACT`; version unit tests (FR-6)
- T1.2 `blocked` on `record_test_results` and the new outcome reporting (FR-1)

### Phase 2 — read tools
- T2.1 `get_execution_history` (FR-2)
- T2.2 `list_test_plans` and `get_test_plan` (FR-3)
- T2.3 `get_milestone_testing` and cycle filters/fields (FR-4)
- T2.4 Server filters on issues and requirements (FR-5)

### Phase 3 — registry, docs, release
- T3.1 Registry caps, secrecy tests, README tool table, version 0.2.0 (FR-6, NFR-1..3)

## Test strategy

| Gate | Approach |
|---|---|
| unit | stub client on contracts 2.28, 2.30, 2.31, 2.36, 2.40, 2.42, 2.47: request shape and count, refusal by name below each version, mapper output, no secret in output, caps |
| integration | `[~]` the suite needs a QC-Link on 2.47; covered by the live walk |
| bdd | `manual_tests_bdd.md` scenarios from §3 |
| k6 / e2e | `[~]` no HTTP surface of its own / no UI |
| live | a real MCP client over stdio against a running QC-Link on 2.47+: record blocked, read history, plan rollup, milestone testing, filtered issue list; a read token is offered the four reads and no write tool; a 2.28 stub proves nothing regressed |
| deploy | the 0.2.0 release (npm), smoke-checked with `npx -y qc-link-mcp` |
