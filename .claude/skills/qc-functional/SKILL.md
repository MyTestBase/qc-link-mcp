---
name: qc-functional
description: Design the functional (manual) test case suite for a QC-Link backend module or feature using black-box techniques - equivalence partitioning, boundary value analysis, decision tables, state transition testing, error guessing, pairwise, and use-case journeys - and report honest requirement-coverage and automation numbers. Use when asked to design test cases or test scenarios, do "test design", "write test cases", "write functional tests", check "functional coverage", apply "black box" techniques, build a manual test suite, or right after a feature spec reaches status Approved.
---

# qc-functional — functional test case design

Produces the exhaustive per-module case suite under
[specs/functional/](../../../specs/functional/README.md). This skill is the `sdet-reviewer` agent's
**design mode** — it runs before any code, and the same agent's **review mode** (re-running claims,
auditing evidence) is a separate pass invoked through `/qc-gate` and review, not through here. The
gate model and evidence rules live in
[.specify/memory/constitution.md](../../../.specify/memory/constitution.md); the roles and tenancy
rules you must test against live in the same file (Principle VI).

## When this runs

**After the spec reaches `status: Approved`.** That is the trigger. Before approval the acceptance
criteria still move, and cases written against moving criteria are rework.

```
spec.md status: Approved ──► /qc-functional ──► specs/functional/<module>/functional-cases.md
                                   │
                    feeds gate 4 (integration against a real QC-Link) and gate 5 (bdd); gates 6 and 7 are [~] here
```

Design cases **before** the implementation tasks are executed, not after. A case suite written after
the code describes the code; a case suite written from the spec tests the requirement.

## First: read the acceptance criteria

Open `specs/<NNN>-<slug>/spec.md` §5 and §6. **The acceptance criteria are the coverage checklist.**
List every `FR-*`, `NFR-*` and `AC-*.*` before you write a single case, and tick them off as cases
land. You cannot report coverage you did not enumerate.

Then read the real surface so cases name real things: the route module under `src/routes/`, its
controller and service, and the entity's enums under `src/entities/`. If the feature has a frontend
half (`sibling_repo` set in the spec front-matter), read the sibling's screens too — the API case
suite and the UI case suite for the same acceptance criterion still need to agree on what each proves.

## Output

One file per module: `specs/functional/<module>/functional-cases.md`, copied from
[.specify/templates/functional-cases-template.md](../../../.specify/templates/functional-cases-template.md).
Split into `<module>-api.md` and `<module>-ui.md` only when the single file passes roughly 80 cases —
in this repo the UI half almost always belongs in `qc-link-backend/specs/functional/<module>/`
instead, since this repo has no screens of its own.

Case ids are `FC-<MODULE>-<n>` — `MODULE` is the uppercase area tag (`AUTH`, `ISSUE`, `AUDIT`, …), `n`
is append-only within the module and never renumbered. Full id table:
[specs/functional/README.md](../../../specs/functional/README.md).

---

## The techniques

Naming a technique is not applying it. Each section below says what the technique *generates* and
shows it generating cases against real QC-Link behavior.

### EP — Equivalence Partitioning

Split each input into classes where every member is expected to be handled identically. **One case
per class**, valid and invalid alike. If two inputs would exercise different code, they are
different classes.

Worked example — `POST /api/issues` field `priority` (`critical | high | medium | low`):

| Class | Representative | Expected |
|---|---|---|
| Valid enum member | `high` | 201, `data.priority === "high"` |
| Valid, omitted (default applies) | field absent | 201, `data.priority === "medium"` |
| Invalid — outside the enum | `urgent` | 400 `VALIDATION_ERROR` |
| Invalid — wrong type | `3` | 400 `VALIDATION_ERROR` |
| Invalid — empty string | `""` | 400 `VALIDATION_ERROR` |
| Invalid — case mismatch | `HIGH` | 400 (state the expectation; do not assume leniency) |

Six cases, not twenty-four. Do not write `critical`, `high`, `medium` and `low` as four cases — they
are one class. Do write the default-applies case: it is a separate class.

### BVA — Boundary Value Analysis

For every ordered input — string length, count, date, page size, numeric threshold — test
**min-1, min, min+1, max-1, max, max+1**. Bugs live at the edges, not in the middle.

Worked example — test case `title`, 1–255 chars, and `GET /api/issues?limit=`, 1–100:

| Input | Value | Expected |
|---|---|---|
| `title` min-1 | `""` (0) | 400 `VALIDATION_ERROR` |
| `title` min | 1 char | 201 |
| `title` min+1 | 2 chars | 201 |
| `title` max-1 | 254 chars | 201 |
| `title` max | 255 chars | 201, stored untruncated |
| `title` max+1 | 256 chars | 400, nothing written |
| `limit` min-1 | `0` | 400 |
| `limit` max | `100` | 200, ≤100 rows |
| `limit` max+1 | `101` | 400 (never a silent clamp — assert which) |

Dates get the same treatment: a test cycle whose `endDate` equals `startDate` (boundary, allowed),
and one a day earlier (max+1 in the other direction, 400).

### DT — Decision Table

Use when the outcome depends on a **combination** of conditions, not on one input. Enumerate the
conditions, list every reachable combination, collapse the ones that share an action, and write one
case per surviving column.

Worked example — who may edit an issue: role × ownership (reporter or assignee) × issue state.

| Condition | R1 | R2 | R3 | R4 | R5 | R6 |
|---|---|---|---|---|---|---|
| Role | Viewer | Developer | Developer | Tester | Project Owner | Super Admin |
| Is reporter or assignee | any | yes | no | yes | any | any |
| Issue closed | any | no | no | no | no | yes |
| **Action** | 403 | 200 | 403 | 200 | 200 | 200 |

Six cases. Then check the table for holes worth a case of their own: a closed issue edited by a
Developer who *is* the assignee is a genuine rule question — if the spec does not answer it, that is
a Principle IX question, not a guess.

### STT — State Transition Testing

For lifecycle entities. Draw the state/event table, then write **one case per legal transition and
one per illegal transition** — the illegal ones are where the bugs are.

Worked example — test cycle (`planned → in_progress → completed | cancelled`):

| State \ Event | start | complete | cancel | reopen |
|---|---|---|---|---|
| `planned` | `in_progress` | ✗ 409 | `cancelled` | ✗ 409 |
| `in_progress` | ✗ 409 | `completed` | `cancelled` | ✗ 409 |
| `completed` | ✗ 409 | ✗ 409 | ✗ 409 | `in_progress` (if the spec allows) |
| `cancelled` | ✗ 409 | ✗ 409 | ✗ 409 | ✗ 409 |

Sixteen cells → sixteen cases: five legal transitions, eleven rejections. Every rejection asserts
`409` with an `error.code`, **and** that the entity's state is unchanged afterwards.

Same treatment for the other lifecycles: issue status (this repo's configurable status chain, plus
the side effects each transition must produce — an `IssueHistory` row written, an SLA clock started
or stopped), test case status (`draft → in_review → approved → deprecated`, plus "can a deprecated
case be added to a new cycle?"), test run result (`not_run → pass | fail | blocked | skipped`, and
re-execution overwriting a prior result), and team invitation (`pending → accepted | expired |
revoked`; cover accepting an expired invitation, accepting a revoked one, and accepting the same
invitation twice).

Also cover the transitions time causes with no user event: an invitation crossing `expiresAt`, an
issue crossing its SLA target into `warning` then `breached`.

### EG — Error Guessing

The failure modes experience predicts. Not random — a standing checklist you run against every
module:

- Missing, malformed, expired and revoked JWT; a PAT used on a route it should not authorize.
- Missing CSRF token, a stale one, one from another session.
- A well-formed uuid that does not exist → 404. A string that is not a uuid → 400, not 500.
- `null` where a string is expected; a deeply nested object where a scalar is expected.
- Unicode, emoji and RTL text in `title`; leading and trailing whitespace; a 10 MB description.
- SQL-ish and HTML-ish payloads — `'; DROP TABLE issues; --`, `<script>` — stored and rendered inert,
  never executed, never reflected unescaped.
- Two clients updating the same issue concurrently; the same requirement deleted twice.
- Deleting a parent with children — a requirement folder with requirements, a project with cycles.
- Pagination past the last page; `sort` on a column that does not exist.
- Any response body containing `QueryFailedError`, a Postgres code, or a stack frame — a defect
  regardless of status code (Principle VI-adjacent: never leak internals).

### PW — Pairwise / orthogonal

For multi-parameter filters, where the full cross-product is unreasonable. Cover every **pair** of
parameter values at least once, not every combination.

Worked example — the issue list filter: `status` (4) × `priority` (4) × `assignee` (me / others /
unassigned) × `sprint` (active / backlog / none) = 144 combinations. A pairwise set covers all pairs
in ~16 cases. Write those 16, plus these three by hand:

- all filters cleared → the unfiltered list;
- every filter set at once → an intersection that legitimately returns zero rows, rendering the
  empty state rather than a spinner;
- a filter value belonging to another company's project → 404, not a silently empty list.

### UC — Use-case / journey

Cross-role, multi-screen (or, backend-only, multi-endpoint) flows that no single-endpoint case
proves. One case per journey the BRD describes, written as an ordered sequence with the role
switching mid-flow.

Worked example — *defect found during execution*:

1. Project Owner creates the cycle `Regression 2026.09` and adds 12 approved test cases.
2. Tester executes, marks `TC-4` **fail**, and raises an issue from the failure.
3. The issue is created linked to `TC-4`, in the project's first status, and appears in the API
   response the Developer's client polls.
4. Developer moves it to `In progress`, comments, resolves.
5. Tester re-executes `TC-4`, marks **pass**; the cycle's pass rate updates.
6. Viewer reads the cycle and the issue: both readable, no mutating endpoint accepts their token.

These are the cases that get lifted into `manual_tests_bdd.md` for gate 5.

---

## Mandatory cases for every module

No module's suite is complete without all four groups. They are not optional even when the spec
forgets to mention them.

1. **Tenant isolation** — for every endpoint touching a company-owned table: read, update and delete
   a `Globex` id while authenticated in `Acme`. Expected **404, not 403** — a 403 confirms the row
   exists and is itself a leak. Plus one list case proving no foreign row appears under any filter or
   page.
2. **RBAC per role** — every protected action, once per role: Viewer, Developer, Tester, Project
   Owner, Super Admin. Each denial is one API case: the endpoint returns 403. (The matching "the UI
   does not render the control" case belongs to the sibling frontend's suite — API enforcement alone
   is what this repo can prove, and frontend gating alone is not enforcement either way.)
3. **Validation boundaries** — BVA and EP on every field the endpoint accepts, including fields the
   client should not be able to set at all (`companyId`, `id`, `createdAt` — a payload carrying them
   must be rejected or ignored, and the case says which).
4. **API error envelope** — 400, 401, 403, 404, 409, 422 and 500 paths each assert the exact shape
   `{ "success": false, "error": { "message", "code", "details" } }`, a stable `code`, and no
   Postgres text or stack frame in the body.

## Layering: this repo designs the API case, the sibling designs the UI case

An API case and a UI case for the same acceptance criterion are **two cases with two ids**, and for a
cross-repo feature they live in two different repos' `specs/functional/` trees. When a requirement
has both surfaces, this repo's suite covers the API half only:

| | API case (here) | UI case (sibling repo) |
|---|---|---|
| Address | method + path | screen + route |
| Input | payload, headers, auth | the interaction: clicks, typing, drag |
| Output | status code + response envelope | the rendered state after it |
| Catches | contract, validation, tenancy, RBAC enforcement | gating, cache invalidation, empty/error/loading states, optimistic rollback |

Never write a UI case here to avoid coordinating with the sibling repo — if the feature has a
frontend half, its suite belongs there, and this file's report should say so explicitly rather than
padding requirement coverage with cases this repo cannot execute.

---

## Coverage policy

**Requirement coverage: 100%.** Every `FR-*`, every `NFR-*` and every acceptance criterion **this
repo owns** has at least one functional case. This is the design goal and it is non-negotiable. A
requirement with no case is a gap in the suite, listed in the gap table with an owner — never quietly
absent.

**Automation benchmark: 90–95% of designed cases** carry `[AUTO]` or `[AUTOMATABLE]`. **100%
automation is explicitly not expected.** A suite reporting 100% automated is either miscounting or has
quietly dropped the cases that need a human.

Every case carries exactly one marker:

| Marker | Means |
|---|---|
| `[AUTO]` | Automated and running — name the test file |
| `[AUTOMATABLE]` | Designed for automation, not yet written — name the target gate |
| `[MANUAL]` | Cannot be automated — **reason required** |
| `[SEMI]` | Partly automatable — say which part is automated and which part a human judges |

### What legitimately cannot be automated here

This is the honest list for QC-Link's backend. A `[MANUAL]` reason should normally be one of these;
anything else deserves a second look at whether it is really unautomatable.

| Area | Why a human is required |
|---|---|
| Real email delivery | Invitation, password-reset and notification mail actually arriving via SMTP, and rendering correctly across clients. A mail-catcher proves the send, not the delivery or the rendering. |
| Third-party OAuth consent | The GitHub authorization screen is not ours to drive; automating it is fragile and violates the provider's terms. |
| Exploratory testing | Unscripted probing of a new module — the point is that the steps are not written in advance. |
| Timing / clock-dependent long schedules | Invitation expiry, SLA breach and digest jobs over real elapsed days. Automate the clock-injected version; a human confirms the real one at least once per release. |
| Destructive infrastructure scenarios | Database failover, disk exhaustion, Redis loss, SMTP outage degradation. |

Visual/aesthetic judgement, CAPTCHA, cross-browser rendering nuance and payment-flow UI belong to the
frontend's own `[MANUAL]` list, not this one — a backend suite claiming them is padding, not honesty.

Write the reason on the case: *"[MANUAL] — real SMTP delivery; the invitation payload must be
inspected against the actual provider, which no mock SMTP call covers."* Never a bare "manual".

### Per-module coverage report

Every suite ends with the summary table from the template, filled in with real counts:

- **requirements covered %** — requirements with ≥1 case ÷ requirements in the spec this repo owns
  (target 100%);
- **acceptance criteria covered %** — the finer-grained number, and the honest one;
- **cases automated %** — `[AUTO]` ÷ designed cases, and `[AUTO]+[AUTOMATABLE]` against the 90–95%
  benchmark;
- **gap list** — every uncovered requirement and every unwritten case, each with an owner;
- **manual case reasons** — one row per `[MANUAL]` / `[SEMI]`.

Report the numbers you counted. Do not round up, do not mark a case `[AUTO]` because it *could* be
automated, and do not claim a test file exists without opening it.

---

## Linking back and forward

**Back to the spec.** Add the `FC-*` ids to the spec's §11 Traceability Matrix, so a single grep
answers "what covers `FR-7`?":

```bash
grep -rn "FR-7" specs/<NNN>-<slug>/ specs/functional/ src
```

**Forward to the gates** ([`/qc-gate`](../qc-gate/SKILL.md)):

| Gate | What this suite hands it |
|---|---|
| 4 integration | Every `[AUTO]`/`[AUTOMATABLE]` tool case → a vitest case in `tests/integration/` driven against a real QC-Link, titled with its `FR-*` |
| 5 bdd | The `UC` journeys and the `[MANUAL]` cases → Given/When/Then in `specs/<NNN>-<slug>/manual_tests_bdd.md` |
| 6 k6 | `NFR-*` cases hand their thresholds to the k6 script; they are not proved by a functional case |
| 7 e2e | Not owned here — the sibling repo's `[AUTO]` UI cases feed its own Playwright suite |

The functional suite does not close a gate by itself. It is the design that makes gates 4, 5 and 6
complete instead of arbitrary.

## Procedure

1. Confirm `status: Approved` in the spec front-matter. If not, stop and say so.
2. Enumerate every `FR-*`, `NFR-*` and `AC-*.*` this repo owns — that list is the checklist.
3. Read the routes, entities and, if the spec has a `sibling_repo`, the sibling's screens, so cases
   name real endpoints, enums and (where relevant) screens.
4. Walk the techniques in order — EP, BVA, DT, STT, EG, PW, UC — recording which requirement each
   case came from and which technique generated it.
5. Add the four mandatory groups: tenant isolation, RBAC, validation boundaries, error envelope.
6. Mark automation honestly, with a reason on every `[MANUAL]` and `[SEMI]`.
7. Fill the technique-coverage matrix and the coverage summary. Anything below 100% requirement
   coverage goes in the gap list with an owner.
8. Add the `FC-*` ids to the spec's traceability matrix and update the coverage index in
   [specs/functional/README.md](../../../specs/functional/README.md).

## Report

State: the module, the file written, requirements covered / total with the percentage, acceptance
criteria covered / total, cases designed, the `[AUTO]` / `[AUTOMATABLE]` / `[SEMI]` / `[MANUAL]`
split against the 90–95% benchmark, and the gap list. If coverage is below 100%, say so in the first
line — do not bury it under the totals. If the feature has a frontend half, name the sibling suite
this one depends on for full traceability.
