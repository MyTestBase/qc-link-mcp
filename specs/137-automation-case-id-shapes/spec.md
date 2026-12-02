---
feature: "137"
slug: automation-case-id-shapes
version: 0.1.1
status: Implemented      # 0.1.1 (2026-11-12): built, merged and verified
brd_sources: [BRD-INTEG-2, BRD-AUTOMATION-1]
repo_role: mcp
sibling_repo: qc-link-backend   # and the third half in the other client repo, same NNN
sibling_spec: ../../../qc-link-backend/specs/137-automation-case-id-shapes/spec.md
sibling_issue: innago-property-management/qc-link-backend#750
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-12
---

# Specification: MCP accepts the real automation case id shapes

> Amends `136-mcp-automation-links` (the `TC-<AREA>-NNNN` pre-check). Written for business stakeholders.

## 1. Overview

QC-Link's backend feature `137-automation-case-id-shapes` widens the automation case id it accepts when a
test case is linked to an automated test: from exactly `TC-<AREA>-NNNN` to capital area segments, a
two-to-four-digit number and an optional letter (`MC-AT-07`, `AEA-01`, `TC-EXP-0076a`, `TC-POA-SET-0003B`).
Survey 2026-11-12: `innago-playwright` and `innago-performance` already fit; 715 of `in-playwright-mock`'s
~1,900 case ids do not. This half makes the MCP server accept the same shapes, **only against a QC-Link that does** (API
contract 2.27), so it never promises a link an older server will refuse.

## 2. Non-Goals

- No change to which repositories may be linked, to link removal, or to verification.
- No loosening on an older QC-Link: the strict four-digit rule stays there.
- No free-form ids: lowercase area, a missing number, one digit and five-plus digits stay refused.

## 3. User Scenarios

### Primary flow
**As a** QA using Claude, **I want** to link a mock case to `MC-AT-07` **so that** coverage is recorded for every automation repo.

1. Given QC-Link 2.27 and a registered `in-playwright-mock`, when I `link_automation` with `MC-AT-07`, then the link is made.
2. Given QC-Link 2.26 or older, when I do the same, then the tool refuses before calling, naming the four-digit rule and that the server must be upgraded.
3. Given any QC-Link, `TC-po-exp-0012` is refused locally with the accepted format.

### Edge cases
- Version unreadable: treated as older (strict), never guessed wider.
- `sync_test_cases` / `create_test_case` / `update_test_case` `automationLinks` apply the same rule per link and report a refused link without failing the case.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Rule | `^[A-Z]+(?:-[A-Z0-9]+)*-\d{2,4}[A-Za-z]?$` on contract ≥ 2.27; the old rule below it | one wide rule everywhere | an older server would 422 after the MCP said yes | user 2026-11-12 |
| 2 | Gate | a `CONTRACT_FEATURES.automationCaseIdShapes: '2.27'` entry; `NEWEST_USED_CONTRACT` → 2.27 | read the server's error | existing gating pattern (features 134/135) | spec 134 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2.11 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

On a QC-Link at contract 2.27 or newer, the automation tools accept a case id of capital area segments, a two-to-four-digit number and an optional letter.

**Acceptance criteria**
- AC-1.1 · On 2.27, `link_automation` with `MC-AT-07`, `AEA-01`, `TC-EXP-0076a` and `TC-PO-LV3-BIL-API-0010` each posts the link.
- AC-1.2 · On 2.27, `TC-po-exp-0012`, `TC-PO-EXP-00121`, `TC-PO-EXP-1` and `PO` are refused locally; nothing is sent.
- AC-1.3 · `sync_test_cases` and `create_test_case` `automationLinks` apply the same rule per link on 2.27.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

On a QC-Link older than 2.27, or whose version cannot be read, the four-digit `TC-<AREA>-NNNN` rule stays in force and the refusal says why a wider id is not accepted there.

**Acceptance criteria**
- AC-2.1 · On 2.26, `MC-AT-07` is refused locally with a message naming contract 2.27.
- AC-2.2 · On 2.26 every id accepted before this feature is still accepted.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

The tool descriptions and the README state the accepted shape and the version it needs.

**Acceptance criteria**
- AC-3.1 · The `link_automation` description and the README name the rule, give `MC-AT-07` as an example, and say "QC-Link API contract 2.27 or newer".

## 6. Non-Functional Requirements

### NFR-1: No regression
- **Category**: Reliability
- **Source**: spec 136
- **Requirement**: every id accepted before is accepted after on every contract; unit suite stays green (≥ the current count)
- **Verification**: a table test over old-valid ids, run for 2.26 and 2.27

## 7. Success Criteria

- **SC-1**: On dev at 2.27, Claude links an `in-playwright-mock` case with a two-digit id.
- **SC-2**: On 2.26 the refusal names the upgrade, not "invalid".

## 8. API Surface

Calls the existing automation-links routes; no new route. Reads the contract version via the existing startup check.

## 9. Data Model

None. A constant and a gate entry.

## 10. Security & Tenancy

No new write scope. The pre-check is anchored and bounded; the server remains the authority (its 422 is surfaced if reached).

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1, FR-2 | T1.1 | `src/tools/automationSupport.test.ts`, `automationLinks.test.ts` | unit |
| FR-1 (sync) | T1.2 | `syncAutomationLinks.test.ts` | unit |
| FR-3 | T1.3 | `src/readme.test.ts` | unit |
| NFR-1 | T1.1 | same | unit |

## 12. Assumptions & Dependencies

- **Depends on**: backend 137 (contract 2.27, issue #750). Until it deploys, the 2.27 path is exercised against a stub.
- **Paired with**: frontend 137 (the link form).

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-12 | — | initial draft, approved by the owner | Claude could not link `in-playwright-mock` cases whose ids are not four-digit |

| 0.1.1 | 2026-11-12 | — | Implemented | built, merged, verified |
