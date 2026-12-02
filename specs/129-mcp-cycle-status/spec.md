---
feature: "129"
slug: mcp-cycle-status
version: 0.5.0
status: Approved         # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: null       # MCP-only. The backend gap this exposes (`closed` unknown to the API) is its own issue, not a half of this feature
sibling_spec: null
sibling_issue: null
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-05
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-11-05   # 0.5.0 (FR-8, FR-9: adopt backend 130 / contract 2.22) approved by the owner in session 2026-11-05 ("small changes, already approved from my side"); earlier: 0.3.0 and 0.4.0 re-approved by the owner in session the same day (rulings on closed cycles; subset and case edits)
---

# Specification: MCP Cycle Status — change a cycle's status, duplicate a cycle

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

Feature 128 lets a QA's assistant create a test cycle and publish results into it. It cannot then
**finish** the cycle. Marking it in progress, completed, cancelled or closed, or making a fresh copy of
it for the next round, still means leaving the assistant for the QC-Link web app.

This feature adds two tools to the write group: one that **changes a cycle's status**, and one that
**duplicates a cycle**. Both do exactly what the web app does for the same user — including the web
app's rule that **a closed cycle can no longer be changed** — and nothing more. It continues
`BRD-INTEG-2.2` (§3.1 of `BRD-INTEG-2`, the cycle workflow) after feature 128.

Both tools are offered only to an assistant holding a read-write token.

**A closed cycle is a finished record (owner ruling 2026-11-03).** No user and no assistant may change its
results in any case, so `record_test_results` (feature 128) now refuses a closed cycle too. To run a
finished cycle's cases again, a QA reuses an **open** cycle — complete it, reopen it, and the iteration
goes up — or **duplicates** the cycle, which is allowed even when it is closed.

To run only **some** of a cycle's cases again (say 10 of its 20), the assistant duplicates the cycle —
choosing the cases to copy in the same call — or trims a copy afterwards: a third tool adds cases to, and
removes cases from, an **open** cycle. It never removes a case that already has a result.

## 2. Non-Goals

- **Deleting anything** — test cases (duplicate clean-up included) or cycles. Deferred by the owner
  2026-11-02; it also reverses 128's "nothing deletes" rule and needs its own decision.
- Changing the backend. QC-Link's API does not declare `closed` as a status and does not itself refuse
  to change a closed cycle; both are web-app behaviour today. Making the API enforce them is a separate
  backend issue, and this feature does not depend on it.
- Any other cycle edit: renaming, changing dates or owner, linking a
  milestone, rebaselining.
- Per-result changes inside a cycle (feature 128's `record_test_results` covers results).
- A status "duplicate". Duplicating is making a copy of a cycle, not a state a cycle is in.
- Reopening a closed cycle. The web app does not allow it, so no tool does.
- Enforcing the closed rule inside QC-Link itself. Until backend feature 130 ships (qc-link-backend#707),
  this server holds the rule for the two tools that could break it.
- Changing the *configurations* of a cycle, or adding cases by folder (cases are named by key).

## 3. User Scenarios

### Primary flow
**As a** Tester on a QC-Link project, **I want** my assistant to start, complete, cancel or close a test
cycle and to copy a cycle for the next round **so that** a run's whole life is handled without opening the
browser.

1. Given a planned cycle, when the QA says "start the regression cycle", then its status becomes in
   progress and the answer says what it was and what it is now.
2. Given a cycle whose results are all in, when the QA says "mark it complete", then its status becomes
   completed.
3. Given a completed cycle, when the QA says "close it", then it becomes closed, and any later request to
   change it is refused.
4. Given a cycle, when the QA says "duplicate it for the payments regression", then a new planned cycle
   exists holding the same cases and configurations, **named for the work the assistant is doing**, and the
   answer gives its name and case count.

5. Given a cycle of 20 cases, when the QA says "run these 10 again in a new cycle", then a new planned cycle
   holds exactly those 10 — copied in one step, or copied whole and then trimmed — and nothing of the
   original changes.
6. Given a planned cycle, when the QA says "add TC-12 and drop TC-3", then the cycle holds that set and the
   answer says what was added and removed.

### Edge cases
- Removing a case that **already has a result** is refused, naming the case; only cases not yet run can be
  taken out of a cycle.
- Removing more than one case is previewed and needs a confirmation naming the count.
- A **closed** cycle: any status change, and any recording of results, is refused by name, before anything
  is sent, and the answer says nothing was changed.
- Asking for the status the cycle already has changes nothing and says so.
- A cycle of another project or company, or one that does not exist, is refused as not found.
- A Viewer, or a read token, is refused and the refusal is shown; a read token never sees the tools.
- Duplicating a cycle with many cases is **previewed** and needs a confirmation naming the count.
- Duplicating a cycle that holds no cases is refused rather than creating an empty copy.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Which statuses a cycle can be moved to | `planned`, `in_progress`, `completed`, `cancelled`, `closed` | Only the four the API names | The web app offers all five; `closed` is a stored value the UI writes and filters on, though the API's own list omits it | user 2026-11-02 ("I see closed status for test cycles") |
| 2 | Changing a closed cycle | **The tool refuses**, by name, before sending anything | Trust the API to refuse | The API does not refuse today; the web app does. A tool must not do what the user cannot do in the browser (hard rule 4) | user 2026-11-02 |
| 3 | Other transitions | **Unrestricted** between the four open statuses, as in the web app (including completed back to planned or in progress) | Enforce a lifecycle order | Matches the web app; stricter rules would be this server inventing policy | assumed — flag for review |
| 4 | The iteration counter on reopening | **Handled in two steps.** Now: the tool does not send an iteration (the API reads no such field, so the web app's `iteration + 1` never lands) and the answer reports the cycle's iteration as QC-Link holds it. Later, once QC-Link bumps it itself on reopening (backend feature, contract gate), the tool reports the bump | Replicate the web app's request; have the tool compute the bump | Sending a field the API ignores implies an effect it does not have; the rule belongs on the server so every client agrees | user 2026-11-03 ("handle iterations if possible"); verified in backend `testCycle.controller.ts` |
| 5 | Duplicating | **Clone, then name it.** The tool composes the web app's steps: read the cycle's cases (each once) and configurations, create a new cycle. The caller **names the copy for the task it is carrying out** | A backend clone endpoint; an automatic `(Copy - N)` name | None exists; the copy's name is how a QA later finds the run, and the assistant knows the task. Name, dates, description and owner are otherwise copied; the copy is `planned` and its iteration is 1 | user 2026-11-03 |
| 6 | Copy name | **Required.** It is the first thing a QA sees in the cycle list, so it is never defaulted to a number. No `(Copy - N)` fallback | Optional name with the web app's `(Copy - N)` fallback | The owner wants the copy named for the assistant's task; a required argument makes the model state it | user 2026-11-03 |
| 7 | Retrying a write | **Never automatically** | Bounded retry | Same as feature 128 (TD-4): a retried create can duplicate | constitution; 128 TD-4 |
| 11 | Running only some of a cycle's cases | **Both**: `duplicate_test_cycle` takes an optional list of case keys to copy, and a new tool `update_test_cycle_cases` adds and removes cases on an open cycle | Only one of them | The one-call copy avoids a transient full-size copy and is atomic; the trim tool is the owner's own flow (duplicate, then remove extras) and also covers adding cases | user 2026-11-03 ("u decide best approach"; example: 20 cases, 10 wanted) |
| 12 | Removing a case that has a result | **Refused by the tool** for any case with a recorded result (manual or automated); only not-yet-run cases can be removed | Leave it to the API | The API drops a manual result together with the case and refuses only automated ones, which would quietly modify a result; the owner's rule is that results are never modified | assumed from user 2026-11-03 ("never modify results") — flag for review |
| 13 | Removing several cases | One call may remove at most 100 and **more than one** is previewed first, confirmed by repeating the call with the count | Remove without a preview | Hard rule 10: a destructive tool is bounded | constitution |
| 14 | Closed cycles in the list | `excludeClosed` is a new argument, **sent only on contract ≥ 2.22 and refused by name below it**; absent or false changes nothing | Always hide closed cycles; filter the closed rows in this server | QC-Link answers the page and the total; an older QC-Link silently ignores an unknown input, so it must be refused rather than passed | backend 130; the version.ts convention (134 TD-1) |
| 15 | Coded 409s (`CYCLE_CLOSED`, `CYCLE_AUTOMATION_IN_PROGRESS`) | Mapped **by code, whatever the contract**: an older QC-Link never sends them, so the mapping costs nothing there | Gate the wording on 2.22 | A code is only ever seen where it is sent | owner 2026-11-05 |
| 8 | Where the tools live | The existing **write group** (4 tools become 6); the read group is untouched | A new group | One rule for what a read token sees | 128 TD-3 |
| 9 | Results of a closed cycle | **Never modified through the assistant**: `record_test_results` reads the cycle first and refuses a closed one before sending | Rely on QC-Link to refuse | QC-Link does not refuse today (backend 130 FR-7 will); the owner's rule is "in any case", so it cannot wait for a backend release | user 2026-11-03 |
| 10 | Duplicating a closed cycle | **Allowed** | Refuse, as the web app currently does (it hides Duplicate on a closed cycle) | Duplicating is how a closed cycle's cases are run again; the copy is a fresh planned cycle, so nothing of the closed one is touched. Frontend 130 FR-5 brings the web app in line | user 2026-11-03 |

## 5. Functional Requirements

### FR-1 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (cycle workflow) · **Since**: 0.1.0 · **Changed**: 0.2.0 (2026-11-03)

An assistant can change a test cycle's status.

**Acceptance criteria**
- AC-1.1 · Given a project, a cycle and one of `planned`, `in_progress`, `completed`, `cancelled` or
  `closed`, the cycle holds that status afterwards and the answer gives the cycle's name, its previous
  status and its new status.
- AC-1.2 · A status outside those five is refused at the boundary, naming the five.
- AC-1.3 · Asking for the status the cycle already has sends no change and the answer says it was already
  in that status.
- AC-1.4 · The tool changes only the status; the cycle's name, dates, owner, cases and results are
  unchanged.
- AC-1.5 · A cycle of another project or company, or one that does not exist, is refused as not found.
- AC-1.6 · The answer states the cycle's iteration as QC-Link holds it. When a completed cycle is reopened
  (to `planned` or `in_progress`), the answer says whether QC-Link moved the iteration; on a QC-Link that
  does not yet do so, it says the iteration was **not** changed.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1; the QC-Link web app · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

A closed cycle cannot be changed through the assistant.

**Acceptance criteria**
- AC-2.1 · Given a cycle whose status is `closed`, a request to set any status — including `closed` — is
  refused before any change is sent, with a message that a closed cycle cannot be changed and that the
  QC-Link web app behaves the same.
- AC-2.2 · The refusal is an error result, never an empty or successful-looking answer, and the answer
  states that nothing was changed.
- AC-2.3 · Setting a cycle to `closed` is allowed from every other status; afterwards AC-2.1 applies.

### FR-3 · v1.3 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (cycle workflow) · **Since**: 0.1.0 · **Changed**: 0.4.0 (2026-11-03)

An assistant can duplicate a test cycle, naming the copy for the task it is carrying out.

**Acceptance criteria**
- AC-3.1 · Given a cycle and a name, a new cycle with **that name** is created in the same project holding
  the same cases, each once, and the same configurations, with the original's description, dates and
  owner, status `planned` and iteration 1; the answer gives its identifier, name and case count.
- AC-3.2 · A call without a name, or with a blank one, is refused at the boundary naming the field, and
  nothing is created. The tool never invents a name.
- AC-3.3 · A cycle with more than 50 cases is previewed first: the answer states the count and creates
  nothing until the call is repeated confirming that count.
- AC-3.4 · A cycle with no cases is refused and nothing is created.
- AC-3.5 · The original cycle is unchanged, and the copy carries none of its results.
- AC-3.6 · A cycle that cannot be seen by the user is refused as not found, and nothing is created.
- AC-3.7 · A **closed** cycle can be duplicated (owner ruling 2026-11-03 — duplicating is how a finished
  cycle is run again; the web app is brought in line by frontend 130); only changing it is refused.
- AC-3.8 · The answer names the original and the copy, so the QA can tell which is which.
- AC-3.9 · Given a list of case keys, the copy holds **only** those cases of the original (each once); a key
  that is not a case of the original is listed in the answer as not in the cycle and is not added.
- AC-3.10 · If none of the given keys is in the original, nothing is created and the answer says so; with
  no list the copy holds every case, as before.
- AC-3.11 · The preview threshold (more than 50 cases) applies to the number of cases the copy would hold.

### FR-4 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.3–§2.4 · **Since**: 0.1.0 · **Changed**: 0.4.0 (2026-11-03)

Every tool of this feature is a write tool, exactly as permitted as the same action by that user in QC-Link, and every
refusal is shown.

**Acceptance criteria**
- AC-4.1 · With a read-write token the server advertises these tools; with a read token, or when QC-Link
  cannot say what the token permits, it advertises none of them, and a call made anyway is refused before any
  request is sent.
- AC-4.2 · A 401, 403, 404 or 409 from QC-Link reaches the caller as an error result with QC-Link's reason
  and a statement of what was or was not changed.
- AC-4.3 · A write is never retried automatically, including after a rate-limit answer or a timeout; the
  answer says the outcome is unknown when it is.
- AC-4.4 · No tool can delete a cycle, case or result. Taking a case out of a cycle (FR-7) removes it from
  that cycle only and never deletes the case.
- AC-4.5 · The token never appears in any tool result, log line or error.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (cycle workflow); owner 2026-11-03 · **Since**: 0.4.0 · **Changed**: 0.4.0 (2026-11-03)

An assistant can add cases to, and remove cases from, an open test cycle.

**Acceptance criteria**
- AC-7.1 · Given a cycle and case keys to add and/or remove, the cycle holds its former cases plus those
  added minus those removed, and the answer lists what was added, what was removed, and the cycle's case
  count afterwards.
- AC-7.2 · A key to add that is already in the cycle, a key to remove that is not in the cycle, and a key
  that matches no case are each listed by name and change nothing; a key named both to add and to remove
  is refused at the boundary.
- AC-7.3 · A case that **already has a result** in the cycle is never removed: the call is refused as a
  whole, naming the cases, and nothing changes.
- AC-7.4 · Removing **more than one** case is previewed first — the answer lists the cases that would go
  and nothing changes until the call is repeated confirming that count.
- AC-7.5 · A **closed** cycle is refused before anything is sent, as in FR-2.
- AC-7.6 · A call that would leave the cycle with no cases is refused; asking for a set it already holds
  changes nothing and says so.
- AC-7.7 · More than 100 keys to add, or to remove, in one call is refused at the boundary.
- AC-7.8 · A refusal from QC-Link (a Viewer, an unknown cycle, the API's own rule against dropping a case
  with automated results) reaches the caller as an error result with QC-Link's reason.

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.4; owner ruling 2026-11-03 · **Since**: 0.3.0 · **Changed**: 0.3.0 (2026-11-03)

The assistant cannot record results into a closed cycle.

**Acceptance criteria**
- AC-6.1 · Given a closed cycle, `record_test_results` is refused **before any result is sent**, as an error
  result that names the cycle, says a closed cycle's results cannot be changed and that nothing was
  recorded, and points to duplicating the cycle or using an open one.
- AC-6.2 · The refusal holds whatever QC-Link would have answered, and for every result in the call —
  there is no partial recording.
- AC-6.3 · A cycle in any other status records results exactly as before (feature 128 FR-3).
- AC-6.4 · A cycle the user cannot see, or that does not exist, is refused as not found, as before.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

A QA can learn both tools from the documentation alone.

**Acceptance criteria**
- AC-5.1 · The README lists both tools with the five statuses, the closed rule, that duplicating
  makes a new planned cycle without results, and that the copy must be named for the assistant's task.
- AC-5.2 · Each tool's description says when to use it and when not to, and that it changes QC-Link.
- AC-5.3 · The README and the project instructions state the write group now has six tools, and that
  nothing deletes.

## 6. Non-Functional Requirements

### FR-8 · v1.0 · Active
**Priority**: Should · **Source**: backend feature 130 (API contract 2.22), qc-link-mcp#60; owner 2026-11-05 · **Since**: 0.5.0 · **Changed**: 0.5.0 (2026-11-05)

An assistant can list a project's test cycles without the closed ones.

**Acceptance criteria**
- AC-8.1 · On a QC-Link reporting contract 2.22 or newer, `list_test_cycles` with `excludeClosed: true` asks QC-Link to leave closed cycles out; the rows and the total it answers with exclude them (QC-Link does the filtering, not this server).
- AC-8.2 · With `excludeClosed` absent or `false` the answer is exactly what it is today: every cycle, closed ones included.
- AC-8.3 · On a QC-Link below 2.22, `excludeClosed: true` is refused by name, naming contract 2.22, before any request; absent or `false` works as today.
- AC-8.4 · When closed cycles were left out the answer says so, so an empty list is not read as "this project has no cycles".

### FR-9 · v1.0 · Active
**Priority**: Should · **Source**: backend feature 130 (API contract 2.22), qc-link-mcp#60; owner 2026-11-05 · **Since**: 0.5.0 · **Changed**: 0.5.0 (2026-11-05)

A refusal because a cycle is closed, or because automation is still running, is said in words the assistant can act on.

**Acceptance criteria**
- AC-9.1 · When QC-Link refuses closing a cycle with 409 `CYCLE_AUTOMATION_IN_PROGRESS`, the answer says the cycle cannot be closed while automation is queued or running, carries QC-Link's own sentence and how many runs it counts (`context.runningBatches`, a number), and says to wait for them to finish and close the cycle again; nothing is retried.
- AC-9.2 · When QC-Link refuses a write to a closed cycle with 409 `CYCLE_CLOSED` (a cycle change, or a result or case write that reached QC-Link), the answer says the cycle is closed and can no longer change, and points at `duplicate_test_cycle` for a copy to work in.
- AC-9.3 · Both are error results (`isError: true`), never retried, and carry no token or internal detail; every other 409 is reported exactly as before.
- AC-9.4 · The closed-cycle refusal this server makes itself, before any request, is unchanged, so an older QC-Link behaves the same.

### NFR-1: A status change or copy cannot happen by accident
- **Category**: Security
- **Source**: `BRD-INTEG-2.4`
- **Requirement**: Neither tool is advertised to, or executes for, a read token; a closed cycle is never
  changed; a copy of more than 50 cases needs a confirmation naming the count.
- **Verification**: unit tests over the registry per token permission and over the closed refusal; a live
  walk with a read token (tools absent) and a read-write token (tools present).

### NFR-2: Fits inside one working session
- **Category**: Performance
- **Source**: `BRD-INTEG-2` NFR-3 (scaled)
- **Requirement**: Duplicating a 200-case cycle completes in under 15 seconds against QC-Link on dev,
  inside the per-token allowance (1000 requests a minute).
- **Verification**: timed live run on dev with a throwaway cycle.

### NFR-3: The record is the user's
- **Category**: Observability
- **Source**: `BRD-INTEG-2` NFR-4
- **Requirement**: A status change or a copy is recorded against the user in QC-Link exactly as one made
  in the web app.
- **Verification**: open the changed and the copied cycle in the QC-Link web app after the live walk.

## 7. Success Criteria

- **SC-1**: A QA says "start it", "mark it complete", "close it"; the web app shows the cycle in each
  status in turn, and a fourth request to change it is refused.
- **SC-2**: A QA says "duplicate cycle X"; the web app shows a planned `X (Copy - 1)` with the same cases
  and none of X's results.
- **SC-3**: A QA with a read token cannot make the assistant change a cycle, and is told why.

## 8. API Surface

The tools, not endpoints (the endpoints are in §9).

| Tool | What it does | Needs | Requirement |
|---|---|---|---|
| `update_test_cycle_status` | Move a cycle to `planned`, `in_progress`, `completed`, `cancelled` or `closed`; refuses a closed cycle | Tester | FR-1, FR-2 |
| `duplicate_test_cycle` | New planned cycle, named by the caller, with the same cases and configurations — or only the cases whose keys are given; preview then confirm above 50 cases | Tester | FR-3 |

| `update_test_cycle_cases` | Add and/or remove cases of an open cycle by key; never removes a case with a result; previews a removal of more than one | Tester | FR-7 |

All are in the **write group**, offered only for a read-write token (FR-4). The read group is unchanged.

Errors: 400 invalid input (named field) · 401 token not accepted · 403 `TOKEN_READ_ONLY`, role or company ·
404 not found · 409 conflict · 429 reported, not retried.

## 9. QC-Link API surface consumed

`qc-link-mcp` owns no data and touches no database (Constitution VI).

| Capability | QC-Link endpoint | Contract | Requirement | On refusal |
|---|---|---|---|---|
| Read the cycle (current status) | `GET /projects/:pid/test-cycles/:cid` | 1.x | FR-1, FR-2, FR-3 | surfaced |
| Change the status | `PUT /projects/:pid/test-cycles/:cid` with `{status}` only | 1.x | FR-1 | surfaced |
| Read the cycle's cases | `GET /projects/:pid/test-cycles/:cid/executions` | 1.x | FR-3 | surfaced |
| Create the copy | `POST /projects/:pid/test-cycles` | 1.x | FR-3 | surfaced |
| Resolve a case key | `GET /projects/:pid/test-cases/by-key/:key` | 2.9 | FR-3, FR-7 | not found reported per key; others surfaced |
| Set a cycle's cases | `PUT /projects/:pid/test-cycles/:cid` with `{testCaseIds}` only | 1.x | FR-7 | surfaced |
| List cycles without the closed ones | `GET /projects/:pid/test-cycles?excludeClosed=true` | 2.22 | FR-8 | surfaced; below 2.22 refused by name, no request |
| Refusals with a code | `409 CYCLE_CLOSED`, `409 CYCLE_AUTOMATION_IN_PROGRESS` (with `context.runningBatches`, a count) on the status, result and case writes | 2.22 | FR-9 | said in words, never retried |
| Read the cycle before recording results | `GET /projects/:pid/test-cycles/:cid` | 1.x | FR-6 | surfaced |
| Token's permission | `GET /users/me/tokens/current` | 2.5 | FR-4 | write tools withheld |

A tool whose endpoint is newer than the QC-Link it faces is refused by name (`CONTRACT_FEATURES`); none
of these is newer than contract 1.x.

## 10. Security & Tenancy

- QC-Link enforces company scoping and project roles (Tester or above for both actions); this server
  enforces nothing it could get wrong and surfaces every refusal (hard rule 5). The one rule it does
  hold itself is the closed-cycle refusal, which mirrors the web app and **adds no capability**.
- Writes need a read-write token; a read token is refused by QC-Link and never offered the tools (FR-4).
- The token is never logged or returned. A write is never retried.
- Audit: QC-Link records the update and the insert against the user (NFR-3).

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1 | `src/tools/cycleStatusWrites.test.ts` | unit, live |
| FR-2 | T1.1 | `src/tools/cycleStatusWrites.test.ts` | unit, live |
| FR-3 | T2.1, T5.2 | `src/tools/cycleStatusWrites.test.ts` | unit, live |
| FR-4 | T1.2 | `src/writeSurface.test.ts`, `src/tools/cycleStatusWrites.test.ts` | unit, live |
| FR-7 | T5.1 | `src/tools/cycleCaseWrites.test.ts` | unit, live |
| FR-6 | T4.1 | `src/tools/resultWrites.test.ts` | unit, live |
| FR-5 | T3.1 | `src/readme.test.ts` | unit |
| FR-8 | T6.1 | `src/tools/testCycles.test.ts`, `src/client/version.test.ts` | unit, live |
| FR-9 | T6.2 | `src/client/errors.test.ts`, `src/tools/cycleStatusWrites.test.ts` | unit |
| NFR-1 | T1.2, T3.V | `src/writeSurface.test.ts` | unit, live |
| NFR-2 | T3.V | live timing on dev | live |
| NFR-3 | T3.V | live walk: both cycles in the web app | live |

## 12. Assumptions & Dependencies

- **Assumption**: the API's cycle update accepts `closed` as a status. The column is a plain text column
  and the update handler does not validate the value, and the web app already writes it; **not yet
  proved against the running dev QC-Link** — the first live check, and if it fails the tool's status list
  loses `closed` and this spec returns to Review.
- **Assumption**: the API ignores an `iteration` field on update (verified in the controller's field list),
  so omitting it loses nothing the web app actually achieves. The real fix is a **backend feature** (bump
  on reopening, `closed` declared, closed cycles refused server-side); this feature reports what QC-Link
  does and does not depend on it (TD-4).
- **Assumption**: the five statuses are the web app's complete list today.
- **Depends on**: feature 128's write group and write client, feature 124's token introspection, feature
  106's contract gating.
- **Follow-up (sequenced after this feature, owner 2026-11-03)**: the backend feature above, then a small
  MCP change to report the iteration bump under a contract gate, and a frontend clean-up (stop sending
  `iteration`).

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-02 | — | initial draft, for the owner's review | Owner asked for the MCP to change a test cycle's status (complete, close, cancel, in progress) and to duplicate a cycle; confirmed that a closed cycle must be refused; deletion deferred |
| 0.2.0 | 2026-11-03 | FR-1 | v1.1: AC-1.6 added — the answer reports the cycle's iteration and whether a reopen moved it; TD-4 rewritten; status Approved | Owner 2026-11-03: handle iterations if possible; "Spec and plan approved" |
| 0.2.0 | 2026-11-03 | FR-3 | v1.1: the copy is **named by the caller for its task** (required, no `(Copy - N)` fallback); AC-3.2 replaced, AC-3.8 added; TD-5/6 rewritten | Owner 2026-11-03: duplicate = clone then rename to the task the assistant is carrying out |
| 0.3.0 | 2026-11-03 | FR-3 | v1.2: AC-3.7 rationale corrected — the web app hides Duplicate on a closed cycle today; duplicating a closed cycle is allowed by owner ruling, and frontend 130 brings the web app in line. Behaviour unchanged | A false claim ("the web app allows it") found while drafting backend/frontend 130; owner ruling 2026-11-03 |
| 0.3.0 | 2026-11-03 | FR-6 | FR-6 added: `record_test_results` refuses a closed cycle before sending; TD-9, TD-10 added; overview and non-goals updated | Owner ruling 2026-11-03: no user or MCP may modify the results of a closed cycle, in any case |
| 0.4.0 | 2026-11-03 | FR-3 | v1.3: AC-3.9–3.11 — `duplicate_test_cycle` can copy only the cases whose keys are given | Owner 2026-11-03: run some of a cycle's cases again (example: 10 of 20) |
| 0.4.0 | 2026-11-03 | FR-4 | v1.1: covers every tool of the feature; AC-4.4 clarified (removing a case from a cycle deletes nothing) | Third tool added |
| 0.4.0 | 2026-11-03 | FR-7 | FR-7 added: `update_test_cycle_cases` adds and removes cases of an open cycle; TD-11, TD-12, TD-13 added | Owner 2026-11-03: duplicate, then remove the extra cases, then execute |
| 0.5.0 | 2026-11-05 | FR-8, FR-9 | FR-8 added: `list_test_cycles` takes `excludeClosed` (contract 2.22, refused by name below it); FR-9 added: `CYCLE_CLOSED` and `CYCLE_AUTOMATION_IN_PROGRESS` are said in words; TD-14, TD-15 added | Owner 2026-11-05: the MCP did not use backend 130's API-side additions (qc-link-mcp#60); "small changes, already approved from my side" |
