---
feature: "900"
slug: validator-fixture-orphanfr
version: 1.0.0
status: Approved
brd_sources: [BRD-QC-1]
repo_role: backend
sibling_repo: null
sibling_spec: null
sibling_issue: null
owner: vishal.tyagi@taazaa.com
last_updated: 2026-09-15
---

# Specification: Validator Fixture — Good

Fixture spec for `validate-spec.sh`. It is deliberately minimal and deliberately valid: every rule
the validator enforces holds here, so any failure against this folder is a validator defect.

## 1. Overview

A health endpoint reports whether the API process can reach PostgreSQL, so an operator can tell a
running process from a working one. Satisfies BRD-QC-1.

## 2. Non-Goals

- No Redis, queue or downstream-service checks.
- No metrics, histograms or alerting.

## 3. User Scenarios

### Primary flow
**As a** Super Admin, **I want** a health endpoint **so that** I can tell a running process from a
working one.

1. Given the API and its database are up, when an operator calls the health endpoint, then it
   answers 200.

### Edge cases
- What happens when the database connection is refused?

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Health check depth | one `SELECT 1` against PostgreSQL | process-liveness only; full dependency sweep | liveness alone lies when the database is gone; a full sweep makes the probe itself flaky | BRD-QC-1 §2 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-QC-1 §2 · **Since**: 1.0.0 · **Changed**: 1.0.0 (2026-09-15)

The health endpoint reports database reachability in its response body.

**Acceptance criteria**
- AC-1.1 · `GET /api/health` with PostgreSQL reachable returns 200 and body `{"status":"ok","db":"up"}`
- AC-1.2 · `GET /api/health` with PostgreSQL refusing connections returns 503 and body `{"status":"degraded","db":"down"}`

### FR-2 · v1.0 · Active
**Priority**: Should · **Source**: BRD-QC-1 §3 · **Since**: 1.0.0 · **Changed**: 1.0.0 (2026-09-15)

The health endpoint reports the Redis connection state alongside the database state.

**Acceptance criteria**
- AC-2.1 · `GET /api/health` with Redis reachable returns body field `"cache":"up"`
- AC-2.2 · `GET /api/health` with Redis refusing connections returns body field `"cache":"down"`

## 6. Non-Functional Requirements

None for this fixture — the feature adds no measurable load, security or reliability constraint
beyond the existing API baseline.

## 7. Success Criteria

- **SC-1**: An operator can distinguish a running process from a working one in a single request.

## 8. API Surface

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| GET | `/api/health` | none | any | FR-1 |

Error cases: 503 when the database is unreachable.

## 9. Data Model

| Entity | Change | Migration | Requirement |
|---|---|---|---|
| none | none | none | FR-1 |

## 10. Security & Tenancy

The endpoint is unauthenticated and company-agnostic: it reads no company-owned table and returns
no tenant data. No CSRF, rate limiting or audit logging is added.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1 | `src/tests/health.test.ts` | unit, integration, live |

## 12. Assumptions & Dependencies

- **Assumption**: the API owns exactly one PostgreSQL connection pool.
- **Depends on**: the existing TypeORM data source.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 1.0.0 | 2026-09-15 | FR-1 | initial specification | BRD-QC-1 |
| 1.0.0 | 2026-09-15 | FR-2 | initial specification | BRD-QC-1 |
