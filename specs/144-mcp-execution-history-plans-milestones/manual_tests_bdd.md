# Manual tests (BDD): execution history, test plans and milestone testing (MCP 144)

Setup: a QC-Link on contract 2.47 or newer (walked on 2.48); a project with two cases, one cycle containing both, one test plan with that cycle attached and scoped from it, and a milestone the plan and cycle share. Drive each tool from a real MCP client (stdio) with a read-write token, then a read token.

## Scenario 1 — FR-1: a blocked result is recorded and supersedes the earlier one
- **Given** case A has a recorded `pass` in the cycle · **When** `record_test_results` sends `blocked` for case A · **Then** the outcome is `updated`, it names the superseded earlier result, and the cycle counts include `blocked: 1`. Sending the same blocked result again is a `duplicate`.

## Scenario 2 — FR-1: blocked is refused below contract 2.30
- **Given** a QC-Link older than 2.30 · **When** a `blocked` result is sent · **Then** that item is rejected locally, naming contract 2.30, and nothing is sent for it.

## Scenario 3 — FR-2: the attempt history of a case and of one execution
- **Given** case A has two attempts · **When** `get_execution_history` is called for the case, then for the cycle and execution (attempts, then changes) · **Then** attempts come newest first with the current one marked, the change log is returned, and no token id appears anywhere in the output. Filters (`result`, `currentOnly`) narrow the list.

## Scenario 4 — FR-3: test plans, rollup, scope and units
- **Given** the plan above · **When** `list_test_plans` and `get_test_plan` (include rollup, scope, units; units filtered by status) are called · **Then** the plan lists with its cycle count, the rollup headline shows blocked and failed counts, scope and units return one row per case, and an unknown plan is refused as not found.

## Scenario 5 — FR-4: milestone testing and cycle filters
- **Given** the shared milestone · **When** `get_milestone_testing` and `list_test_cycles` (planId, milestoneId, planId `none`) are called · **Then** the milestone shows its plan and cycle, the cycle list shows plan name and `blockedCount`, and `none` returns no cycles here; an unknown milestone is refused.

## Scenario 6 — FR-5: server-side issue and requirement filters
- **Given** a QC-Link on 2.47 or newer · **When** `list_issues` (severity, sort) and `list_requirements` (status list, priority, type, sort, githubIssue) are called · **Then** QC-Link accepts them; an invalid id is reported as QC-Link's refusal. On an older QC-Link the new filters are refused by name.

## Scenario 7 — FR-6 / negative path: a read-only token
- **Given** a read token · **When** the client lists tools · **Then** 21 tools are offered, including the four new reads, and no write tool; history reads still work.
