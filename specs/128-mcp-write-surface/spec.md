---
feature: "128"
slug: mcp-write-surface
version: 0.4.0
status: Approved         # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: null       # MCP-only increment (TD-1); the paired backend sync is a later feature
sibling_spec: null
sibling_issue: null
owner: maintainer@example.com
last_updated: 2026-11-11
approved_by: maintainer@example.com
approved_on: 2026-11-11   # re-approved by the owner in session after the 0.4.0 amendment (136 D-1); 2026-11-05 for 0.2.0 / 0.3.0 (135 D-1, D-2); first approved 2026-11-02
---

# Specification: MCP Write Surface — cycles, results and cases

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW.
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

Acme's QAs author test cases in `example-functional-cases`, run them, and record what happened.
QC-Link — the **dev** instance, `https://qc-link.example.com` — is where those cases and their runs
are meant to be kept. Today the MCP server can only **read** QC-Link, so every cycle, result and case
edit still means leaving the assistant for a browser.

This feature lets a QA ask their assistant to **create a test cycle**, **publish the results of a manual
run into it**, and **add or update a test case** — with the same access they have in the QC-Link web app
and no more. It is the first increment of `BRD-INTEG-2.2` (§3.1 of `BRD-INTEG-2`: `2.2.5`, `2.2.6`,
`2.2.10`, and single-case forms of `2.2.1`/`2.2.3`/`2.2.4`) and the BRD's own *W0/W1 without the bulk
sync*. It is the primary use case the owner named (2026-10-08).

Every write tool is offered **only to an assistant holding a read-write token**; a read token sees no
write tool at all.

## 2. Non-Goals

- **Bulk push of the whole corpus (5,451 cases)** with preview, apply and a stale-preview refusal
  (`BRD-INTEG-2.2.1`/`.2`, tool `sync_test_cases`). It needs an idempotent push-by-source-ID in QC-Link
  itself, which does not exist; it is the **second increment**, a paired backend feature (TD-1).
- Test plans (`BRD-TEST-5` does not exist), triggering automation, attaching evidence to a result,
  creating a defect from a result, adding cases to an existing cycle. Each is a later increment.
- **Deleting anything.** No tool deletes a case, folder, cycle or result (the exceptions, a shared step group and one automation link, are AC-6.4 as of 0.4.0). Retiring a case is setting
  its status to deprecated.
- The `blocked` result. QC-Link has no such outcome; a result named `blocked` is refused by name, never
  mapped to another outcome.
- Making QC-Link the authoring home of the cases. `example-functional-cases` stays the source of truth.
- Acting as anyone but the token's owner. There is no executor field; the executor is always the user.

## 3. User Scenarios

### Primary flow
**As a** Tester on a QC-Link project, **I want** my assistant to create a cycle for the cases I am about
to run, record my results as I go, and add the cases I wrote **so that** QC-Link holds the cases, the
run and its result without me retyping them.

1. Given a read-write token, when the assistant starts, then it offers the write tools alongside the
   read tools; given a read token, it offers the read tools only.
2. Given a project and a list of case keys, when the QA asks for "a cycle for these", then QC-Link
   holds a cycle with exactly those cases and the assistant names any key it could not find.
3. Given a cycle, when the QA says "TC-12 passed, TC-13 failed because the amount is wrong", then each
   result is recorded against the right case in that cycle, attributed to the QA, and the cycle's totals
   move.
4. Given a case written in `example-functional-cases`, when the QA asks to add it to QC-Link, then it is
   created in the right folder with its steps; asking again does not create a second one.

### Edge cases
- A **read** token, or a token whose permission is unknown, is never given a write tool.
- A Viewer on the project, a project in another company, or an unknown key is **refused and the
  refusal is shown** — never an empty or successful-looking answer.
- A batch with one bad item records the good ones and reports the bad one by name.
- The same results sent twice change nothing the second time.
- A key that matches no case is reported, not silently dropped, and a cycle is not created from nothing.
- A folder selection that matches many cases is **previewed** and needs a confirmation naming that count.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | How the write surface is delivered | **MCP-only first**; bulk corpus push is a later paired backend feature | Everything at once with a backend sync; emulating the push by label search | QC-Link's API already creates cases and cycles and records results by key (contract 2.11); only the idempotent bulk push is missing, and it is a separate backend feature. QAs get cycles, results and single edits soonest | user 2026-11-02 |
| 2 | What decides whether write tools exist | **The token's permission alone** (`read_write`) | Also an explicit opt-in setting | One thing for a QA to get right; the API already refuses a read token for every write. This is the BRD's W5 end state | user 2026-11-02 |
| 3 | Where write tools live | A **separate write group**, loaded only for a read-write token; the read group stays 14 tools | Raising the single cap of 15 | Keeps the reason for the cap (a model choosing among too many tools) | `BRD-INTEG-2` §2.5, Appendix C |
| 4 | Retrying a write | **Never automatically.** A 429 or timeout is reported with what is known and the caller decides | Bounded retry as for reads | A retried create can duplicate; results are idempotent only when the caller gives them an id | constitution hard rule 6 |
| 5 | Source ID of a case | The `example-functional-cases` ID (`TC-ACH-001`) is stored on the QC-Link case as a **label** `source:<id>`; "already added" means a case with exactly that label exists in the project (the list filter is a substring match, so the tool confirms the exact label) | A new column (backend change); matching by title | Works on today's API and keeps the source ID visible in QC-Link; the backend's own source-ID column arrives with the bulk-sync increment | assumed — **flag for review** |
| 6 | Cycle dates when the QA gives none | Start **today**, end **14 days later** | Refuse until given; leave empty | QC-Link requires both dates; a default a QA can read and change beats a refusal on a field they do not care about | assumed — **flag for review** |
| 7 | Where a pushed case lands | `persona › module › feature` becomes a folder path that is **created if missing and never renamed, moved or removed** | Case in the project root | `BRD-INTEG-2.2.3` | `BRD-INTEG-2` §3.1 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

The write tools are offered only to an assistant whose token is read-write.

**Acceptance criteria**
- AC-1.1 · With a read-write token the server advertises the write tools in addition to the read tools.
- AC-1.2 · With a read token, or when QC-Link cannot say what the token permits (an older QC-Link, or a
  failed introspection), the server advertises **no** write tool.
- AC-1.3 · A write tool that is somehow invoked with a read token is refused before any request is
  sent, with the token-read-only explanation.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2.5 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

An assistant can create a test cycle in a project from a list of case keys, a folder, or both.

**Acceptance criteria**
- AC-2.1 · Given a name and case keys, a cycle is created holding exactly the cases those keys name,
  and the answer gives the cycle's identifier, name and case count.
- AC-2.2 · A key that matches no case is listed in the answer as not found. If **no** key matches, no
  cycle is created.
- AC-2.3 · A folder selection includes that folder's descendants, takes only live (not deprecated)
  cases, and is **previewed first**: the answer states the case count and creates nothing until the
  call is repeated confirming that count.
- AC-2.4 · A selection of more than 50 cases is previewed the same way, whichever way it was chosen.
- AC-2.5 · With no dates given the cycle starts today and ends 14 days later, and the answer says so.
- AC-2.6 · A Viewer, or a project the user cannot see, is refused with QC-Link's reason, and no cycle exists.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2.6, 2.2.10 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

An assistant can publish manually run results into a cycle, each with its own outcome.

**Acceptance criteria**
- AC-3.1 · Each result names a case key, an outcome (`pass`, `fail` or `skipped`) and may carry notes
  and a caller-chosen id; each is recorded against that case in that cycle with the user as executor
  and marked as recorded through the assistant.
- AC-3.2 · The answer gives an outcome for **every** result — recorded, updated, duplicate, unmatched,
  ambiguous, rejected or conflict — and the cycle's counts afterwards. A partly failing batch is reported
  as partly failing.
- AC-3.3 · Sending the same batch again changes nothing and reports every result as a duplicate.
- AC-3.4 · A result whose outcome is `blocked` is refused by name before anything is sent, with the
  outcomes QC-Link does have; the other results in the call are still sent.
- AC-3.5 · More than 200 results in one call is refused at the boundary with the limit named; the
  assistant splits the run itself.
- AC-3.6 · A result for a case that is not in the cycle, or a cycle of another project, is reported as
  unmatched or refused — never a success.
- AC-3.7 · No field names an executor other than the user, and none is sent.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2.1, 2.2.3 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

An assistant can add a test case to a project, with its steps, in the folder its source places it in.

**Acceptance criteria**
- AC-4.1 · Given a title, steps (each an action and an expected result), and optionally preconditions,
  overall expected result, priority, labels, status and automation intent, a case is created and the
  answer gives its QC-Link key and identifier.
- AC-4.2 · Given a folder path (`persona › module › feature`), the folders that do not exist are created
  and the case lands in the last one; the answer names any folder it created. An existing folder is
  never renamed, moved or removed.
- AC-4.3 · Given a source ID (`TC-ACH-001`), the case carries it as a label; asking again for the same
  source ID in the same project creates nothing and answers with the key of the case that exists.
- AC-4.4 · A new case is created `ready` unless the caller names a status.
- AC-4.5 · A title that is empty, a step with no action, or a priority QC-Link does not have is refused
  at the boundary naming the field.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2.1, 2.2.4 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

An assistant can update an existing test case, identified by key, identifier or source ID.

**Acceptance criteria**
- AC-5.1 · Only the fields the caller names change; the answer lists exactly which fields changed and
  the case's new version.
- AC-5.2 · Naming the same values the case already holds changes nothing and creates no version.
- AC-5.3 · Setting the status to deprecated retires the case without deleting it; its history stays.
- AC-5.4 · A case of another project or company, or one that does not exist, is refused as not found.
- AC-5.5 · The tool has no way to delete a case.

### FR-6 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.3, 2.4 · **Since**: 0.1.0 · **Changed**: 0.2.0 (2026-11-05)

A write is exactly as permitted as the same action by that user in QC-Link, and every refusal is shown.

**Acceptance criteria**
- AC-6.1 · A 401, 403, 404 or 409 from QC-Link reaches the caller as an error result with QC-Link's
  reason and the statement that nothing was changed (or what was), never as an empty or successful answer.
- AC-6.2 · A read-only token, a token for another company, and a Viewer role each surface their own
  named refusal.
- AC-6.3 · A write is **never retried** automatically, including after a rate-limit answer or a
  timeout; the answer says the outcome is unknown when it is.
- AC-6.4 · No write tool deletes, with **exactly two exceptions**: `delete_shared_step` (feature 135 FR-4), which deletes one shared step group per call, only on an exact-name confirmation, and which QC-Link refuses while any case uses the group; and `unlink_automation` (feature 136 FR-3), which removes one automation link of one case per call and never a case, repository or run. The write client's `delete` accepts only those two path shapes and refuses every other path locally, so there is no other delete path in any write tool.
- AC-6.5 · The token never appears in any tool result, log line or error.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-02)

A QA can learn the write workflow from the documentation alone, including how `example-functional-cases`
maps onto it.

**Acceptance criteria**
- AC-7.1 · The README describes creating a read-write token, the three workflows (cycle, results, case),
  what each refusal means, and what the write tools will not do.
- AC-7.2 · The README maps a case in `example-functional-cases` (ID, title, preconditions, steps with
  `||`, expected result, priority, labels, automation, retired) onto the case tool's fields, and a
  `results.csv` row onto a result.
- AC-7.3 · The description of each write tool says when to use it and when not to, and that it changes
  QC-Link.

## 6. Non-Functional Requirements

### NFR-1: A write cannot happen by accident
- **Category**: Security
- **Source**: `BRD-INTEG-2.4`
- **Requirement**: No write tool is advertised to, or executes for, a read token; no tool can delete except `delete_shared_step` (one shared step group per call, the group's exact name
  as confirmation, refused by QC-Link while any case uses it) and `unlink_automation` (one automation link of one case; AC-6.4); a selection that creates a cycle from more than 50 cases needs a confirmation naming the count.
- **Verification**: unit tests over the registry for each token permission; a live walk with a read
  token showing the write tools absent and a read-write token showing them present.

### NFR-2: A run's worth of results fits in one working session
- **Category**: Performance
- **Source**: `BRD-INTEG-2` NFR-3 (scaled)
- **Requirement**: Publishing 600 results (three calls of 200) completes in under 30 seconds against
  QC-Link on dev, inside the per-token allowance (1000 requests a minute since 2026-11-02, backend#705; 300 before).
- **Verification**: timed live run on dev with a throwaway cycle.

### NFR-3: The record is the user's
- **Category**: Observability
- **Source**: `BRD-INTEG-2` NFR-4
- **Requirement**: A result, case or cycle written through the assistant is recorded against the user in
  QC-Link's audit and history exactly as one made in the web app, and results are marked as made through
  the assistant.
- **Verification**: open the written entities in the QC-Link web app after a live walk.

## 7. Success Criteria

- **SC-1**: A QA says "create a cycle for these 12 cases", then "TC-3 failed, the rest passed"; QC-Link
  shows the cycle with 11 passed and 1 failed, each result by that QA, with no browser.
- **SC-2**: A case from `example-functional-cases` is added once; asking again creates no duplicate.
- **SC-3**: A QA with a read token cannot make the assistant change anything, and is told why.

## 8. API Surface

The tools, not endpoints (the endpoints are in §9).

| Tool | What it does | Needs | Requirement |
|---|---|---|---|
| `create_test_cycle` | Cycle from case keys and/or a folder; preview then confirm for large selections | Tester | FR-2 |
| `record_test_results` | Batch of manual results into a cycle, an outcome per item | Tester | FR-3 |
| `create_test_case` | Case with steps in a folder path, idempotent by source ID | Tester | FR-4 |
| `update_test_case` | Change named fields; deprecate to retire | Tester | FR-5 |

All four are the **write group**, offered only for a read-write token (FR-1). The read group is unchanged.

Errors: 400 invalid input (named field) · 401 token not accepted · 403 `TOKEN_READ_ONLY`, role or
company · 404 not found · 409 conflict · 429 reported, not retried.

## 9. QC-Link API surface consumed

`qc-link-mcp` owns no data and touches no database (Constitution VI).

| Capability | QC-Link endpoint | Contract | Requirement | On refusal |
|---|---|---|---|---|
| Resolve keys to cases | `GET /projects/:pid/test-cases/by-key/:key` | 2.9 | FR-2 | not found is reported per key; others surfaced |
| Cases of a folder | `GET /projects/:pid/test-cases?folderId=…&hideDeprecated=true` | 2.18 | FR-2 | surfaced |
| Create a cycle | `POST /projects/:pid/test-cycles` | 1.x | FR-2 | surfaced |
| Record manual results | `POST /projects/:pid/test-cycles/:cid/results` | 2.11 | FR-3 | per-item outcome; batch refusal surfaced |
| Read cycle totals | `GET /projects/:pid/test-cycles/:cid` | 1.x | FR-3 | surfaced |
| Folders | `GET`/`POST /projects/:pid/test-folders` | 1.x | FR-4 | surfaced |
| Find a case by source label | `GET /projects/:pid/test-cases?labels=source:…` | 2.17 | FR-4 | surfaced |
| Create / update a case | `POST /projects/:pid/test-cases`, `PUT …/:id` | 1.x | FR-4, FR-5 | surfaced |
| Token's permission | `GET /users/me/tokens/current` | 2.5 | FR-1 | write tools withheld |

A write tool whose endpoint is newer than the QC-Link it faces is refused by name, as the read tools do
(`CONTRACT_FEATURES`). Token requests are exempt from CSRF in QC-Link (backend #449), so a token write
needs no cookie handshake.

## 10. Security & Tenancy

- QC-Link enforces company scoping and project roles (Tester or above for every write here); this server
  enforces nothing it could get wrong and surfaces every refusal (hard rule 5).
- Writes need a read-write token; a read token is refused by QC-Link (`TOKEN_READ_ONLY`) **and** never
  offered the tools (FR-1).
- The token is never logged or returned. A write is never retried.
- Audit: QC-Link's audit subscriber records each insert and update against the user; results carry the
  assistant origin (NFR-3).
- `example-functional-cases` contains shared QA login fixtures; no tool reads or sends them.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1, T1.2 | `src/writeSurface.test.ts`, `src/client/QcLinkWriteClient.test.ts` | unit, live |
| FR-2 | T2.1 | `src/tools/cycleWrites.test.ts` | unit, live |
| FR-3 | T2.2 | `src/tools/resultWrites.test.ts` | unit, live |
| FR-4 | T3.1 | `src/tools/testCaseWrites.test.ts` | unit, live |
| FR-5 | T3.2 | `src/tools/testCaseWrites.test.ts` | unit, live |
| FR-6 | T1.1 | `src/client/QcLinkWriteClient.test.ts`, `src/writeSurface.test.ts`, `src/tools/*Writes.test.ts` | unit, live |
| FR-7 | T4.1 | `src/readme.test.ts` | unit |
| NFR-1 | T1.2, T4.V | `src/writeSurface.test.ts` | unit, live |
| NFR-2 | T4.V | live timing (local; dev not measured) | live |
| NFR-3 | T4.V | live walk: executions show origin `manual_assistant` and the user as executor | live |

## 12. Assumptions & Dependencies

- **Assumption**: the dev QC-Link (contract ≥ 2.18) is the instance QAs use; every endpoint in §9 exists
  there (verified 2026-11-02: contract 2.21).
- **Verified 2026-11-02 (backend `testCaseListFilters.ts`)**: the case list's `labels` filter is a
  **substring** match, so `source:TC-1` also finds `source:TC-10`. FR-4's idempotency therefore asks QC-Link
  to narrow by the label and then **confirms an exact label match on what comes back**, never trusting the
  filter alone (AC-4.3).
- **Assumption**: a QA creates a **read-write** token on the dev token page (`/settings?tab=pat`).
- **Depends on**: feature 124's startup introspection (token permission), feature 106's tool surface and
  contract gating.
- **Depends on (later increments)**: a QC-Link push-by-source-ID endpoint, for the bulk sync.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-02 | — | initial draft, for the owner's review | Owner asked for QAs to create cycles, publish results and add/update cases through the MCP against dev QC-Link, using example-functional-cases; TD-1 and TD-2 decided by the owner 2026-11-02 |
| 0.1.1 | 2026-11-02 | — | status Approved; TD-5 and TD-6 stand as written | Owner approval in session 2026-11-02 ("Spec approved"); validation project is the local `example-local` project |
| 0.1.2 | 2026-11-02 | — | Clarification, no requirement changed: NFR-2 quotes the per-token allowance as 1000 requests/minute (was 300). The front-matter version had lagged the 0.1.1 row and now matches | backend#705 raised the limit after the live walk showed 300 capped a case push near 100/min |
| 0.2.0 | 2026-11-05 | FR-6 | AC-6.4: "no tool deletes" becomes "no tool deletes except `delete_shared_step`" (one group per call, exact-name confirmation, refused by QC-Link while in use, Project Admin) | Feature 135 decision D-2, owner-approved 2026-11-05 (full CRUD on shared step groups, narrowly). Behaviour change, so status returns to Review for the owner to re-confirm Approved |
| 0.3.0 | 2026-11-05 | NFR-1 | "no tool can delete" becomes "no tool can delete except `delete_shared_step`", matching AC-6.4 as amended in 0.2.0 | Owner instruction 2026-11-05: update the references now that shared step deletion is allowed (feature 135 D-2); NFR-1 had been left contradicting AC-6.4 |
| 0.3.1 | 2026-11-05 | — | status Approved (re-approval of 0.2.0 and 0.3.0) | Owner approval in session 2026-11-05; no behaviour change |
| 0.4.0 | 2026-11-11 | FR-6, NFR-1 | AC-6.4: "no tool deletes except `delete_shared_step`" becomes "…except `delete_shared_step` and `unlink_automation`" (one automation link of one case per call, never a case, repository or run; the write client's `delete` accepts only those two path shapes). NFR-1 matches | Feature 136 decision D-1, owner-approved in session 2026-11-11 (the human re-approval, Principle III rule 4; status stays Approved on that ruling). `BRD-INTEG-2` 1.3.2 in the backend repo must record the second exception — owed, not editable from here |
