---
module: <module>                     # folder name under specs/functional/ — auth, issues, test-cycles, …
feature: "NNN"                       # the feature spec this suite derives from
slug: <slug>
brd_sources: [BRD-<AREA>-<n>]
version: 1.0.0
status: Draft                        # Draft → Review → Approved → Maintained → Deprecated
last_updated: <YYYY-MM-DD>
owner: <team / individual>
coverage_target: 100%                # requirement coverage — non-negotiable design goal
automation_status: 0% automated (0/0) # recomputed on every edit from the case table
---

# Functional Test Cases: <Module Title>

**Spec**: [../../<NNN>-<slug>/spec.md](../../<NNN>-<slug>/spec.md) ·
**BDD journeys**: [../../<NNN>-<slug>/manual_tests_bdd.md](../../<NNN>-<slug>/manual_tests_bdd.md) ·
**Folder rules**: [../README.md](../README.md)

The exhaustive black-box case suite for this module. Every functional and non-functional requirement
in the spec, and every acceptance criterion under it, is proved by at least one case here. Journey
scenarios for gate 5 live in `manual_tests_bdd.md`, not in this file.

## 1. Scope

- **Requirements covered**: FR-1 … FR-<n>, NFR-1 … NFR-<n>
- **Surfaces**: API `<base path>` · UI `<screens>`
- **Roles in scope**: `UserRole` — Viewer · Developer · Tester · Project Owner · Super Admin
  (ascending privilege). Plus `CompanyRole` — Company Member · Company Admin — where a case
  exercises a company-management action; these two role dimensions are orthogonal, never merged.
- **Out of scope**: <what another module's suite owns>

## 2. Test data & preconditions

| Fixture | Value |
|---|---|
| Companies | `Acme` (tenant under test), `Globex` (foreign tenant, for isolation cases) |
| Project | `Acme / Payments` |
| Users | one per role, all in `Acme`; one Super Admin in `Globex` |
| Seed | <cycles, requirements, issues the cases assume already exist> |

State any case-specific precondition on the case itself; do not repeat these.

## 3. Automation status legend

| Marker | Means | Rule |
|---|---|---|
| `[AUTO]` | Automated and running | Name the test file in the *Automation* column |
| `[AUTOMATABLE]` | Designed for automation, not yet written | Name the target gate (unit / integration / e2e / k6) |
| `[MANUAL]` | Cannot be automated | **Reason required** — a bare "manual" is a defect |
| `[SEMI]` | Partly automatable | Say which part is automated and which part a human must judge |

Target: **100% requirement coverage**, **90–95% of designed cases automated**. 100% automation is
not expected and is not a goal.

## 4. Technique legend

`EP` equivalence partitioning · `BVA` boundary value analysis · `DT` decision table ·
`STT` state transition · `EG` error guessing · `PW` pairwise · `UC` use-case / journey.
How to apply each: [/qc-functional](../../../.claude/skills/qc-functional/SKILL.md).

---

## 5. API cases

### FC-<MODULE>-1 — <what this proves>

| Field | Value |
|---|---|
| **Proves** | `FR-1` / `AC-1.2` (and `BRD-<AREA>-<n>.<m>`) |
| **Technique** | `EP` — valid class: <class> |
| **Layer** | API |
| **Role(s)** | Project Owner |
| **Priority** | Critical \| High \| Medium \| Low |
| **Endpoint** | `POST /api/projects/:projectId/requirements` |
| **Preconditions** | Signed in as Project Owner of `Acme / Payments`; CSRF token held |
| **Payload** | `{ "title": "Card capture", "priority": "high" }` |
| **Expected status** | `201` |
| **Expected envelope** | `{ "success": true, "data": { "id": "<uuid>", "title": "Card capture" } }` |
| **Automation** | `[AUTO]` — `src/tests/integration/requirement.api.test.ts` |

**Steps**
1. Authenticate as the Project Owner and capture the JWT + CSRF token.
2. `POST` the payload to the endpoint.
3. Read the response body and the persisted row.

**Expected result** — 201; envelope exactly as above; the row carries `companyId` of `Acme`.

### FC-<MODULE>-2 — <negative case>

| Field | Value |
|---|---|
| **Proves** | `FR-1` / `AC-1.3` |
| **Technique** | `BVA` — `title` at max+1 (256 chars) |
| **Layer** | API |
| **Role(s)** | Project Owner |
| **Priority** | High |
| **Endpoint** | `POST /api/projects/:projectId/requirements` |
| **Preconditions** | as FC-<MODULE>-1 |
| **Payload** | `{ "title": "<256 chars>" }` |
| **Expected status** | `400` |
| **Expected envelope** | `{ "success": false, "error": { "message": "...", "code": "VALIDATION_ERROR", "details": [ … ] } }` |
| **Automation** | `[AUTOMATABLE]` — integration gate |

**Steps** … **Expected result** — 400; `error.code` is `VALIDATION_ERROR`; no row written; no
Postgres text or stack frame anywhere in the body.

---

## 6. UI cases

### FC-<MODULE>-<n> — <what this proves>

| Field | Value |
|---|---|
| **Proves** | `FR-1` / `AC-1.1` |
| **Technique** | `UC` — create-and-see journey |
| **Layer** | UI |
| **Role(s)** | Project Owner |
| **Priority** | Critical |
| **Screen** | Project → Requirements (`/projects/:id/requirements`) |
| **Preconditions** | Signed in as Project Owner of `Acme / Payments`; the list is empty |
| **Interaction** | Click **New requirement**, enter title `Card capture`, choose priority High, Save |
| **Expected rendered state** | Dialog closes; a toast confirms; the row `Card capture · High` appears at the top of the list without a page reload |
| **Automation** | `[AUTO]` — `../qc-link-frontend/e2e/requirements.spec.ts` |

An API case and a UI case for the same acceptance criterion are **different cases**. When a
requirement has both surfaces, both are required.

---

## 7. Tenant isolation cases

Mandatory for every module that touches a company-owned table.

| Case | Technique | Scenario | Expected |
|---|---|---|---|
| FC-<MODULE>-<n> | `EG` | Project Owner of `Acme` `GET`s a `Globex` id | `404`, `error.code` `NOT_FOUND` — **not 403**; existence is not disclosed |
| FC-<MODULE>-<n> | `EG` | Project Owner of `Acme` `PATCH`es a `Globex` id | `404`; the `Globex` row is unchanged |
| FC-<MODULE>-<n> | `EP` | List endpoint as `Acme` user | Only `Acme` rows; zero `Globex` rows at any page or filter |

## 8. RBAC cases

Two **orthogonal** role dimensions — `UserRole` and `CompanyRole` (`src/entities/User.ts`) — never
merged into one table; a case exercises one dimension or the other, never both at once.

### 8a. `UserRole` cases

One row per role per protected action — the decision table, flattened into cases. Roles in
ascending privilege (a Super Admin passes every gate; each column to its right is a strict subset,
per `src/middleware/authorize.ts`'s cumulative `authorize()` gates).

| Case | Action | Viewer | Developer | Tester | Project Owner | Super Admin |
|---|---|---|---|---|---|---|
| FC-<MODULE>-<n> | create | 403 | 201 | 201 | 201 | 201 |
| FC-<MODULE>-<n> | test-only action | 403 | 403 | 200 | 200 | 200 |
| FC-<MODULE>-<n> | delete | 403 | 403 | 403 | 204 | 204 |

### 8b. `CompanyRole` cases

Company-management endpoints (`requireSuperAdminOrCompanyAdmin`) gate on this **separate** field,
not on `UserRole` — a `Super Admin` still bypasses via the `UserRole` check inside that same
middleware, but a non-super-admin's access here turns on `CompanyRole` alone.

| Case | Action | Company Member | Company Admin |
|---|---|---|---|
| FC-<MODULE>-<n> | manage company settings | 403 | 200 |
| FC-<MODULE>-<n> | manage company settings, foreign company | 403 | 403 (own-company only; a Super Admin bypasses this row) |

Each denial needs its UI twin: the control is **not rendered** for that role, and the direct API
call still returns 403.

## 9. Validation & error-envelope cases

| Case | Field | Technique | Input | Expected status | `error.code` |
|---|---|---|---|---|---|
| FC-<MODULE>-<n> | `title` | `BVA` | empty / 1 / 255 / 256 chars | 400 / 201 / 201 / 400 | `VALIDATION_ERROR` |
| FC-<MODULE>-<n> | `priority` | `EP` | `urgent` (not in enum) | 400 | `VALIDATION_ERROR` |
| FC-<MODULE>-<n> | auth | `EG` | no `Authorization` header | 401 | `UNAUTHORIZED` |
| FC-<MODULE>-<n> | CSRF | `EG` | web session, missing CSRF token | 403 | `CSRF_INVALID` |

## 10. Technique-coverage matrix

Which technique produced cases for which requirement. An empty cell is a deliberate choice, not an
oversight — a requirement with no partitions genuinely needs no `EP` row. A requirement with an
**entirely** empty row is a coverage gap.

| Requirement | EP | BVA | DT | STT | EG | PW | UC |
|---|---|---|---|---|---|---|---|
| FR-1 | FC-…-1 | FC-…-2 | — | — | FC-…-9 | — | FC-…-14 |
| FR-2 |  |  |  |  |  |  |  |
| NFR-1 | — | — | — | — | — | — | — |

## 11. Coverage summary

| Metric | Value |
|---|---|
| Requirements in spec (FR + NFR) | <n> |
| Requirements with ≥1 case | <n> (**<n>%** — target 100%) |
| Acceptance criteria in spec | <n> |
| Acceptance criteria with ≥1 case | <n> (**<n>%**) |
| Cases designed | <n> |
| `[AUTO]` | <n> (<n>%) |
| `[AUTOMATABLE]` | <n> (<n>%) |
| `[SEMI]` | <n> (<n>%) |
| `[MANUAL]` | <n> (<n>%) |
| Automated + automatable | **<n>%** — benchmark 90–95% |

### Gap list

Every requirement or criterion with no case, and every case not yet written. Empty is the only
acceptable steady state.

| Gap | Requirement | Why open | Owner |
|---|---|---|---|
| No case for the concurrent-edit conflict | FR-4 / AC-4.3 | needs a decision on last-write-wins | <who> |

### Manual cases and their reasons

Every `[MANUAL]` and `[SEMI]` case, with the reason it cannot be automated. "Manual" alone is not a
reason.

| Case | Marker | Reason |
|---|---|---|
| FC-<MODULE>-<n> | `[MANUAL]` | Real invitation email delivery and its rendering in Outlook — SMTP delivery is outside the app |
| FC-<MODULE>-<n> | `[SEMI]` | The export is fetched and parsed automatically; a human judges whether the PDF layout is readable |

## 12. Gate linkage

| This suite feeds | How |
|---|---|
| Gate 4 integration | Every `API` case marked `[AUTO]`/`[AUTOMATABLE]` becomes a supertest case citing its `FR-*` |
| Gate 5 bdd | The `UC` cases are lifted into `manual_tests_bdd.md` as Given/When/Then |
| Gate 7 e2e | The Critical and High `UI` cases become Playwright specs |
| Spec §11 | Each `FR-*` row in the spec's traceability matrix names the `FC-*` ids that cover it |

## 13. Change log

| Version | Date | Change |
|---|---|---|
| 1.0.0 | <YYYY-MM-DD> | Initial suite |
