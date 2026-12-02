# Implementation Plan: Automation case id shapes (mcp)

**Feature**: `137-automation-case-id-shapes` · **Spec**: [spec.md](./spec.md) — `Approved` 2026-11-12
**Branch**: `feat/137-automation-case-id-shapes` · **Issue**: innago-property-management/qc-link-mcp#67

## Constitution check

- [x] Spec is `Approved`, every FR has a mechanically checkable AC
- [x] Tenant isolation: no new query; existing scoping untouched
- [x] RBAC: no new action; same roles
- [x] Schema change via migration: no
- [x] No import across the repo boundary
- [x] Gate applicability decided per task, reasons on every `[~]`

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | mcp (pair of three: backend #750, frontend #400, mcp #67) |
| New dependencies | none |
| Migration required | no |
| Feature flag | none |
| Rollback | revert the PR; widened rows already stored stay valid |

## Architecture

tool `run` → `caseIdProblem(caseId, serverVersion)` → `QcLinkWriteClient.post`; `NEWEST_USED_CONTRACT` moves to 2.27. Rule: `^[A-Z]+(?:-[A-Z0-9]+)*-\d{2,4}[A-Za-z]?$`.

## Phases

### Phase 1 — widen the rule
- T1.1 Contract gate `automationCaseIdShapes: 2.27`; `caseIdProblem` takes the server version and picks the wide or strict rule; refusal names 2.27
- T1.2 Thread the version through `link_automation`, `verify`, and the `automationLinks` of sync/create/update
- T1.3 Tool descriptions and README state the rule and "contract 2.27 or newer"

## Test strategy

| Gate | Approach |
|---|---|
| unit | table test: every id accepted before still is; `MC-AT-07`, `AEA-01`, `TC-EXP-0076a`, `TC-PO-LV3-BIL-API-0010`, `TC-PERF-PO-PROP-0001` accepted; `TC-po-exp-0012`, `TC-PO-EXP-00121`, `TC-PO-EXP-1`, `PO` refused |
| integration | N/A for this repo |
| bdd | one scenario per FR in `manual_tests_bdd.md` |
| k6 | N/A: no server |
| e2e | N/A: no UI |
| live | exercise the running app incl. one negative id |
| deploy | after merge: image tag, ArgoCD Synced/Healthy, `GET /api/version` 2.27 (9a); a request on dev (9b) |

## Complexity tracking

None.

## Deferred / descoped

| Item | Requirement | Reason | Decided by |
|---|---|---|---|
| Corpus profile discovery for `innago-playwright` stays four-digit | — | its corpus is four-digit | spec 137 §2 |
