---
feature: "NNN"
slug: <slug>
version: 0.1.0
status: Draft            # Draft → Review → Approved → Implemented → Deprecated
brd_sources: [BRD-<AREA>-<n>]
repo_role: mcp
sibling_repo: null       # qc-link-frontend, when this feature has a UI half
sibling_spec: null       # ../qc-link-frontend/specs/NNN-<slug>/spec.md
sibling_issue: null      # innago-property-management/qc-link-frontend#NN
owner: vishal.tyagi@taazaa.com
last_updated: YYYY-MM-DD
---

# Specification: <Feature Title>

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

What this feature delivers and why, in a short paragraph. Name the BRDs it satisfies.

## 2. Non-Goals

Explicitly out of scope. Anything a reader might reasonably assume is included but is not.
*This section is what prevents scope creep during implementation — do not leave it empty.*

## 3. User Scenarios

### Primary flow
**As a** <role from `.specify/memory/constitution.md` RBAC roles>, **I want** <capability> **so that** <benefit>.

1. Given <starting state>, when <action>, then <observable outcome>.

### Edge cases
- What happens when <boundary / empty / concurrent / permission-denied case>?

## 4. Technical Decisions

Engineering-owned calls made while authoring this spec — a BRD open question explicitly delegated to
engineering, or a design choice with lasting consequences (data model shape, session vs. persisted
state, migration vs. deprecation) that had more than one reasonable answer. Anything **not**
delegated and genuinely unclear is not decided here silently — it is asked (Constitution,
Principle IX) and, once answered, recorded in this same table with its source.

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 |  |  |  |  | *(BRD §n / user YYYY-MM-DD / assumed — flag for review)* |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-<AREA>-<n> §<n> · **Since**: 0.1.0 · **Changed**: 0.1.0 (YYYY-MM-DD)

<One sentence, in the present tense, stating observable behavior.>

**Acceptance criteria**
- AC-1.1 · <exact request → exact response, or exact interaction → exact rendered state>
- AC-1.2 · <the negative case: wrong role, bad input, or a cross-tenant id>

## 6. Non-Functional Requirements

### NFR-1: <Title>
- **Category**: Performance | Security | Reliability | Usability | Observability
- **Source**:
- **Requirement**: <with a number and a load context — "p95 < 200ms at 50 VU", not "fast">
- **Verification**: <the measurement that proves it — response size against a large project,
  tool count in the default surface, latency against a real QC-Link>

## 7. Success Criteria

Measurable, technology-agnostic outcomes a non-engineer can verify.

- **SC-1**: <e.g. "A Project Owner can produce a full audit export in under 30 seconds">
- **SC-2**:

## 8. API Surface

Summary only — detailed endpoint contracts belong in `contracts/`, linked here rather than
duplicated.

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| GET | `/api/…` | required | Project Owner | FR-1 |

Error cases: <status codes and when each is returned>

## 9. Data Model

**Not applicable in this repo** — `qc-link-mcp` owns no data and touches no database
(Constitution VI). Replace this section with **QC-Link API surface consumed**: which endpoints each
tool calls, and what it does when one refuses. Delete the table below.

<!-- backend-only, kept for reference while adapting: Entities and columns added or changed, and the TypeORM migration required. Never `synchronize`
outside local (Constitution, Principle VI).

| Entity | Change | Migration | Requirement | -->
|---|---|---|---|
|  |  |  |  |

## 10. Security & Tenancy

State explicitly, per Principle VI:
- Which tables are company-owned and where `companyId` is enforced for each new query.
- Which roles may perform each new action. **This server enforces nothing** — state which
  QC-Link role the API already requires, and confirm the tool surfaces a refusal rather than
  masking it (Constitution VI).
- Whether any new mutation needs CSRF, rate limiting, or audit logging.

## 11. Traceability Matrix

Every requirement, its task, and the test that proves it. Orphans are spec or plan defects.

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1 | `src/tests/…` | unit, integration, e2e |
| NFR-1 | T2.2 | `tests/integration/…` | integration |

## 12. Assumptions & Dependencies

- **Assumption**: <if wrong, would change the requirement>
- **Depends on**: <other feature, service, or external system>

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | YYYY-MM-DD | — | initial draft | — |
