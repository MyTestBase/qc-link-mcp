---
feature: "144"
slug: mcp-execution-history-plans-milestones
version: 0.1.2
status: Implemented      # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
approved_by: maintainer@example.com
approved_on: 2026-12-02   # owner approved in session with decisions as drafted
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: null       # no backend half: every route used here already ships (contracts 2.30–2.47)
sibling_spec: null
sibling_issue: null
owner: maintainer@example.com
last_updated: 2026-12-10
---

# Specification: Execution history, test plans and milestone testing in the MCP (release 0.2.0)

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

This server was last checked against QC-Link API contract **2.28**. QC-Link now serves **2.48**, and
between the two it gained the features a QA lead asks about most: results that can be **blocked**,
the full **history of every attempt** at a case, **test plans** that group a release's cycles with a
single rolled-up status, a **milestone view** of what is being tested, and **server-side filtering and
sorting** of issues and requirements.

None of that is usable from an assistant today except by hand-writing `qc_link_read` paths, and
recording a `blocked` result is not possible at all (the recording tool accepts pass, fail and skipped).
This release adopts those features behind contract gates, so it works the same on a QC-Link that has
them and says plainly when one does not.

Release 0.2.0 is **mostly read-only** (four new read tools; only the existing result recorder changes
on the write side), so it carries little risk. It extends `BRD-INTEG-2` §2.1 (read) and touches §2.2
(write) in one place: the `blocked` result.

## 2. Non-Goals

- **No backend change.** Every route used already ships. This feature only adopts them.
- **No new write tools.** Creating plans, builds or assignments, copying a plan, creating a cycle from
  a plan, attaching evidence, defects, notes and per-step results are deferred to a later release (see
  §12). The one write change is the `blocked` value on the existing result recorder.
- **No builds or "my assignments" tools yet.** A cycle read shows its build and plan; listing builds and
  a tester's own assignments waits for 0.3.0.
- **Nothing deletes**, and nothing that was refused before is allowed now. The existing safeguards
  (preview-before-write, closed cycles read-only, one delete exception each) are unchanged.
- **No support for the "include removed attempts" history option**, which needs the Project Admin role
  and is for audits, not day-to-day questions.

## 3. User Scenarios

### Primary flow
**As a** Tester, **I want** to record a case as *blocked* **so that** a cycle shows what could not be run,
distinct from a failure.

1. Given an open cycle, when I ask the assistant to record case X as blocked with a note, then it is
   recorded as blocked, the cycle's blocked count rises by one, and the answer says whether it
   replaced an earlier result.

**As a** QA lead, **I want** to ask "how has this case done over the last cycles, and who ran it?" **so that**
I can see whether a failure is new or recurring.

2. Given a case run in five cycles, when I ask for its history, then I see each attempt newest first
   with the cycle, result, who ran it and when, and which attempt currently counts.

**As a** release manager, **I want** one status for a release **so that** I do not add up cycles by hand.

3. Given a test plan with three cycles, when I ask for the plan's status, then I see passed, failed,
   skipped, blocked and not-run counts that count each case once by its most recent result, and the
   per-cycle breakdown.

**As a** release manager, **I want** to ask "what is being tested for milestone M?" **so that** I can answer
a stakeholder without opening the web app.

4. Given a milestone with a plan and two cycles, when I ask, then I see both with their headline numbers.

**As a** QA lead, **I want** to find "all high-severity open issues, newest first" or "P0 requirements in
progress" **so that** I get the whole answer, not the first page.

5. Given 600 issues, when I filter by severity and sort, then the count and the pages reflect only the
   matching rows.

### Edge cases
- The QC-Link in use is older than a feature needs: the tool is refused by name with the contract it
  needs, never silently ignoring a filter (the existing `supportsFeature` rule).
- A plan, milestone or case of another company or project: reported "not found", exactly as QC-Link
  answers; never an empty success.
- A closed cycle: recording a result is still refused, as today.
- A blocked result sent twice: the second is reported as a duplicate, not recorded again.
- A read token: it is offered the new read tools and still no write tool.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| D-1 | Tool granularity | Four read tools: `get_execution_history`, `list_test_plans`, `get_test_plan`, `get_milestone_testing`; plan rollup, scope and units are options of `get_test_plan` | One tool per route (about 9) | Keeps the assistant's tool list small and each description focused on one question | session 2026-12-02 |
| D-2 | Tool-count caps | Raise the read cap from 17 to 21; write cap stays 17 | Fold the new reads into `qc_link_read` | The caps exist so a change to the tool count is deliberate (106 AC-9.1); `qc_link_read` has no schema for the model | `src/tools/registry.ts` |
| D-3 | Version gating | One `CONTRACT_FEATURES` entry per capability (2.30, 2.31, 2.36, 2.38, 2.40, 2.42, 2.47); `NEWEST_USED_CONTRACT` becomes 2.47 | Gate on the newest only | A QC-Link on 2.31 must still get history | `src/client/version.ts` |
| D-4 | Below the needed version | New tools refuse by name with the contract needed; `blocked` is refused locally before anything is sent | Send and hope | A silently ignored value would record the wrong result | existing pattern, 129 FR-8 |
| D-5 | History modes | `get_execution_history` takes either a test case (across cycles) or a cycle plus an execution (attempts, optionally the change log of one attempt) | Separate tools | One question: "what happened to this case" | contract 2.31 |
| D-6 | Output shape | Mappers return the fields a model reads well (result, who, when, cycle, counted); ids are kept so a follow-up read works; no token value or hash ever appears | Pass the response through | Same rule as every other tool | 106 FR-3 |
| D-7 | Release | Version 0.2.0; the README tool table and the contract support line are updated in the same change | Patch bump | New tools are a minor release | semver |
| D-8 | Taazaa and other instances | Compatible by contract version only; nothing instance-specific is added | Instance flags | The server asks the instance which contract it speaks | 124 TD-1 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.2.0 · **Changed**: 0.2.0

`record_test_results` accepts `blocked` and reports what each recorded result did.

**Acceptance criteria**
- AC-1.1 · `blocked` is accepted alongside pass, fail and skipped, only when QC-Link is on contract 2.30 or newer.
- AC-1.2 · On an older QC-Link, a call containing `blocked` is refused before anything is sent, naming the contract needed; calls without it behave as today.
- AC-1.3 · Each result is reported as recorded, updated (naming the earlier attempt it replaced and the earlier and sent statuses), duplicate, or conflict, with the reason.
- AC-1.4 · The cycle total in the answer includes the blocked count.
- AC-1.5 · A closed cycle is still refused; nothing about preview, limits or the 200-per-call bound changes.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.2.0 · **Changed**: 0.2.0

A user can read the history of a case: every attempt in a cycle, or every recorded execution across cycles.

**Acceptance criteria**
- AC-2.1 · Given a test case, the tool returns its recorded executions across the project's cycles, newest first, each with cycle, configuration, result, who ran it, when, how it was recorded, and whether it is the current one.
- AC-2.2 · It can be narrowed by result, cycle, tester and "current only"; on contract 2.38 or newer also by plan and build.
- AC-2.3 · Given a cycle and an execution, it returns every attempt of that case in that cycle, newest first, marking the one that counts.
- AC-2.4 · It can return the change log of one attempt (what changed, by whom, how, before and after); no token value appears.
- AC-2.5 · Results are paged (at most 100 per page) and say how many more exist.
- AC-2.6 · On a QC-Link below 2.31 the tool is refused by name with the contract needed.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.2.0 · **Changed**: 0.2.0

A user can list test plans and read one, including its rolled-up status.

**Acceptance criteria**
- AC-3.1 · `list_test_plans` lists a project's plans (active by default; retired or all on request), searchable by name and narrowable by milestone, paged, with each plan's cycle count and last activity.
- AC-3.2 · `get_test_plan` returns the plan's description, entry and exit criteria, its cycles with their counts, and its builds.
- AC-3.3 · It can add the plan's **rollup**: passed, failed, skipped, blocked and not-run counts that count each case once by its latest result, with the per-cycle and per-build figures.
- AC-3.4 · It can add the plan's **scope** and its **units** (each case-and-configuration with its verdict, who decided it and from which cycle); both are paged and filterable as the contract allows.
- AC-3.5 · A plan of another project or company is reported not found.
- AC-3.6 · On a QC-Link below 2.36 the plan tools are refused by name; the rollup, scope and units options need 2.40.

### FR-4 · v1.0 · Active
**Priority**: Should · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.2.0 · **Changed**: 0.2.0

A user can ask what is being tested for a milestone, and filter cycles by plan, build and milestone.

**Acceptance criteria**
- AC-4.1 · `get_milestone_testing` returns the milestone, its plans with their headline figures, and its cycles with their counts.
- AC-4.2 · A milestone with nothing linked returns empty lists, not an error; an unknown milestone is reported not found.
- AC-4.3 · `list_test_cycles` accepts plan, build and milestone filters, each refused by name below its contract (2.36, 2.38, 2.42).
- AC-4.4 · A cycle read shows the cycle's plan, build and blocked count where QC-Link provides them.

### FR-5 · v1.0 · Active
**Priority**: Should · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.2.0 · **Changed**: 0.2.0

Issue and requirement lists filter and sort on the server.

**Acceptance criteria**
- AC-5.1 · `list_issues` accepts severity and a sort field and order; `list_requirements` accepts status, priority, type, severity, assignee, folder-and-below, GitHub issue fragment, sort field and order.
- AC-5.2 · On 2.47 or newer the filters are sent to QC-Link and the reported total counts only matching rows.
- AC-5.3 · On an older QC-Link a call that uses one of these new filters is refused by name; calls without them behave as today.
- AC-5.4 · An invalid value is reported as QC-Link refuses it, not repaired.

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: 106 FR-12 · **Since**: 0.2.0 · **Changed**: 0.2.0

The server states what it supports and who may use what.

**Acceptance criteria**
- AC-6.1 · The supported contract and the newest used contract (2.47) are reported at startup; features a connected QC-Link lacks are listed as unavailable.
- AC-6.2 · The four new tools are offered to a read token and to a read-write token; no new write tool exists.
- AC-6.3 · The README documents each new tool, the contract it needs and the role required (Viewer for all four), and the tool-scope table (README §6) is updated.
- AC-6.4 · The read-tool cap is 21 and the write-tool cap is 17, enforced by test.

## 6. Non-Functional Requirements

### NFR-1: Safety
- **Category**: Security
- **Source**: 106 NFR-1, 124
- **Requirement**: No token, hash or stack trace appears in any new answer, log line or error; access is exactly the user's role.
- **Verification**: secrecy unit tests extended to the new tools; live walk with a read token.

### NFR-2: Request cost
- **Category**: Performance
- **Source**: 106 NFR
- **Requirement**: Each new tool answers with one request, or two when the question needs the plan and its rollup; no tool pages through more than the user asked for.
- **Verification**: unit tests counting requests against the stub.

### NFR-3: Compatibility
- **Category**: Compatibility
- **Source**: 106 FR-12
- **Requirement**: Against a QC-Link on contract 2.28 every existing tool behaves exactly as before.
- **Verification**: existing unit suite unchanged and green; a stub on 2.28 in the new tests.

## 7. Success Criteria

- **SC-1**: An assistant can record a blocked result and read it back in the cycle's counts.
- **SC-2**: An assistant answers "history of this case", "status of this plan" and "what is being tested for this milestone" without `qc_link_read`.
- **SC-3**: On contract 2.28 nothing that worked stops working.

## 8. API Surface

| Tool | Change | Needs | Token | Role | Requirement |
|---|---|---|---|---|---|
| `record_test_results` | accepts `blocked`; reports updated/duplicate/conflict | 2.30 | read-write | Tester | FR-1 |
| `get_execution_history` | **new** | 2.31 (plan/build filters 2.38) | read | Viewer | FR-2 |
| `list_test_plans` | **new** | 2.36 | read | Viewer | FR-3 |
| `get_test_plan` | **new** (rollup, scope, units options) | 2.36 (options 2.40) | read | Viewer | FR-3 |
| `get_milestone_testing` | **new** | 2.42 | read | Viewer | FR-4 |
| `list_test_cycles` | plan, build, milestone filters | 2.36 / 2.38 / 2.42 | read | Viewer | FR-4 |
| `list_issues` | severity and sort | 2.47 | read | Viewer | FR-5 |
| `list_requirements` | status, priority, type, severity, assignee, folder-and-below, GitHub issue, sort | 2.47 | read | Viewer | FR-5 |

Read tools: 17 → 21. Write tools: 17 (unchanged).

## 9. Data Model

None. The server keeps no data; the contract-feature table gains seven entries.

## 10. Security & Tenancy

All new tools read with the user's own token, so another company's data is never visible and a plan,
milestone or case outside the project is "not found". The history reads exclude removed attempts
(which need Project Admin) by never asking for them. `blocked` is a write, available only to a
read-write token and, in QC-Link, to a Tester or above.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | TBD in tasks.md | `src/tools/resultWrites.test.ts` | unit, live |
| FR-2 | TBD | `src/tools/executionHistory.test.ts` | unit, live |
| FR-3 | TBD | `src/tools/testPlans.test.ts` | unit, live |
| FR-4 | TBD | `src/tools/milestoneTesting.test.ts`, `src/tools/testCycles.test.ts` | unit, live |
| FR-5 | TBD | `src/tools/issues.test.ts`, `src/tools/requirements.test.ts` | unit, live |
| FR-6 | TBD | `src/tools/registry.test.ts`, `src/readme.test.ts`, `src/client/version.test.ts` | unit |
| NFR-1 | TBD | `src/client/secrecy.test.ts` | unit, live |
| NFR-2 | TBD | tool tests (request count) | unit |
| NFR-3 | TBD | whole suite | unit |

## 12. Assumptions & Dependencies

- **Depends on**: QC-Link contract 2.30–2.47 being served by the instance under test. Built first
  against a stub; the live walk needs a QC-Link on 2.47 or newer and a token.
- **Assumption**: the contract text in each QC-Link's API history is the source of truth for field
  names; the mappers read unknown fields as ignorable (as for every existing tool).
- **Assumption**: other QC-Link deployments (for example Taazaa's) serve a contract at or above the
  versions each tool needs; a lower one gets the by-name refusal. Their level is not known from here.
- **Deferred to 0.3.0 (candidates)**: builds (list/read/create/close), "my assignments" and cycle
  assignments, create a cycle from a plan and copy a plan, evidence/defect/note and per-step result
  writes, plan scope writes. Each needs its own approval for the write side.
- **Amends**: `BRD-INTEG-2` §2.1 and §2.2 (`blocked`); the BRD lives in the Innago backend repository, so
  the amendment is recorded here and offered to that BRD's owner.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-12-02 | — | initial draft | MCP lags QC-Link by contract 2.29–2.48; the largest user-visible gaps are blocked results, history, plans, milestones and server filters |
| 0.1.1 | 2026-12-02 | — | status Draft → Approved; decisions D-1..D-8 approved as drafted | owner approved in session |
| 0.1.2 | 2026-12-10 | — | status Approved → Implemented | published as qc-link-mcp@0.2.1 on npm (2026-12-10); live walk 24/24 on contract 2.48; owner instruction in session |
