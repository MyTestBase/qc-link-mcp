---
feature: "134"
slug: mcp-adopt-132-133
version: 0.1.2
status: Approved          # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-backend   # the API half is already merged: backend 132 (contract 2.23) and 133 (contract 2.24)
sibling_spec: ../qc-link-backend/specs/133-case-sync-bulk-api/spec.md   # 132 is ../qc-link-backend/specs/132-case-sync-api-gaps/spec.md
sibling_issue: innago-property-management/qc-link-backend#720
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-05
---

# Specification: MCP adopts backend 132 and 133 — use what QC-Link now does itself

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

Feature 131 gave an assistant a way to keep QC-Link in step with the functional-cases repository, and it
did so by **working around QC-Link**: the source ID is only a label, finding a case means scanning the
project, a sync reads every existing case one at a time, links are checked by reading the case again,
custom values are merged here, and a case's issues are found by scanning up to 500 issues. Backend
feature **132** (API contract 2.23) and **133** (contract 2.24, tracking backend#720) have since put each of
those into QC-Link:

- **132 / 2.23** — the link calls say what they linked and why anything was skipped; a case update can
  patch custom values by name; a case read carries its issues; the issue list can be narrowed to one case.
- **133 / 2.24** — a case has a real **source repository and source ID** that can be written, read and
  searched; cases can be synced in bulk (up to 200 per call) by source ID with a preview; the case list can be
  filtered by custom-field value. Existing cases labelled `source:<id>` were given the pair
  (`innago-functional-cases`, `<id>`) by a one-off backfill.

This feature makes the MCP use them, so a sync of the whole corpus is a handful of calls instead of
hundreds, a repeat sync is cheap, and answers come from QC-Link rather than from guesses made here. It
adds no tool: the 15 read and 11 write tools stay, with new arguments. Every use is **gated by the contract
version** QC-Link reports, so an older QC-Link keeps working exactly as today. It continues
`BRD-INTEG-2.2` and is tracked by qc-link-mcp#50.

One hazard needs care: cases this server created **after** the backfill and **before** this change hold the
`source:<id>` label but **no** source ID, so a server-side sync would not recognise them and would create
duplicates. FR-7 closes that before the first server-side sync.

## 2. Non-Goals

- Changing the backend or the web app. Both halves are merged; any gap found is its own backend issue.
- Removing the `source:<id>` **label**. It keeps being written (D-1) so older readers and older QC-Link keep finding cases.
- Dropping the client-side fallbacks. They stay, for a QC-Link older than the contract that introduced each capability.
- **Deleting** anything — cases, links to nothing, custom fields — still deferred (owner 2026-11-02). Unlinking one link is allowed, as today.
- New tools. Read tools stay at 15 (the cap), write tools at 11.
- Custom-field **definitions** (still create-only), and the export routes (`/test-cases/export`) — not used by any tool.
- Test plans, automation trigger, evidence, per-result defects (still `BRD-INTEG-2.2`, remaining).
- Importing from or exporting to Zephyr or any file format.

## 3. User Scenarios

### Primary flow
**As a** Tester using an assistant in the functional-cases repository, **I want** the assistant to push and
find cases using QC-Link's own source ID, bulk sync and filters **so that** a 1,200-case corpus syncs in a
few calls and a second run is nearly free.

1. Given QC-Link 2.24, when the assistant syncs 200 new cases, then QC-Link creates them in one call,
   each case answered as created, and a second identical call answers every case unchanged.
2. Given the same project, when the assistant asks for cases whose source ID starts `TC-POA-LED`, then
   QC-Link narrows the list itself and the assistant reads each case's `sourceRepo` and `sourceId`.
3. Given a case linked to a requirement that does not exist, when the assistant links it, then the answer
   says which was linked and which was skipped and why, from QC-Link's own answer.
4. Given a project with a "Persona" field, when the assistant asks for cases whose Persona is `Property Owner`,
   then only those cases are listed.
5. Given cases created by an earlier version of this server (label, no source ID), when the assistant
   first syncs on QC-Link 2.24, then those cases are given their source ID first, and no duplicate is created.
6. Given a QC-Link on 2.18, when the assistant does any of the above, then each tool behaves as it does today.

### Edge cases
- A **new input** a QC-Link cannot honour (`customProperty` filter below 2.24; a `sourceRepo` filter below 2.24) is **refused by name**, never ignored.
- A source ID already used by another case is reported as **already exists** — not as a failure of the call.
- A match on a deleted case is reported as failed (`deleted_match`), nothing revived.
- A project with more `source:` cases without a source ID than one adoption pass covers is **refused with instructions**, not synced.
- A batch of 150 cases is accepted on 2.24 and refused above 100 on an older QC-Link.
- A read token never sees any write tool; a 403/429 is shown as received and never retried.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Gating | One `CONTRACT_FEATURES` entry per capability at the minor that introduced it: `caseLinkResults`, `caseCustomPropertiesPatch`, `caseIssues` at **2.23**; `caseSourceId`, `caseCustomPropertyFilter`, `caseSync` at **2.24**. `NEWEST_USED_CONTRACT` becomes **2.24** | One entry per release; no gating | The convention in `version.ts`: an older QC-Link silently ignores an unknown input | version.ts; backend contract history 2.23, 2.24 |
| 2 | Older QC-Link | Every tool does what it does today. A **new input** that would be silently ignored is refused by name; an **existing input** keeps working by the old path (D-6) | Refuse everything new; require the newest QC-Link | Self-hosted clients are skewed by design (`BRD-INTEG-2` §7.1) | 106 FR-12; owner decision D-6 |
| 3 | Source ID, write | On ≥2.24 `create_test_case`, `update_test_case` and `sync_test_cases` send `sourceRepo` + `sourceId` **and** still write the `source:<id>` label (D-1) | Column only | A label keeps older readers, older QC-Link and the pre-134 scan working on the same project | assumed — flag for review |
| 4 | Source repository | Configuration value `QC_LINK_SOURCE_REPO`, default `innago-functional-cases` (D-3), read once at startup like the other variables; never a secret, never logged with the token | A required tool argument on every call | The one repository this server serves today is the default the backend backfill used; an argument invites a repository that does not match the backfill | assumed — flag for review |
| 5 | Finding cases | On ≥2.24 `list_test_cases` and `get_test_case` send `sourceId` / `sourceIdPrefix` / `sourceRepo` to QC-Link. The substring `labels` scan stays for `label` and for older QC-Link | Keep scanning | Exact and prefix are the server's job now; no 100-page scans | backend 133 FR-2 |
| 6 | Custom-field filter | New `customProperty` argument on `list_test_cases`: an object of field name or key → value, at most 5, sent as `customProperty[<name>]=<value>`; refused by name below 2.24 (D-5) | Filter client-side | QC-Link filters by type (equality; contains for multiselect) | backend 133 FR-3; assumed — flag for review |
| 7 | Links | On ≥2.23 the link tools read `linked`/`unlinked`/`skipped` from the answer and do **not** re-read; they keep checking the case and ids locally first | Re-read as today | QC-Link now reports what it did; one request less per call | backend 132 |
| 8 | Custom values | On ≥2.23 `update_test_case` and `sync_test_cases` send `customPropertiesPatch`; local type/option validation stays for friendly errors, the read-and-merge goes | Keep merging here | QC-Link merges by name and rejects unknown names itself | backend 132 |
| 9 | A case's issues | On ≥2.23 `get_test_case` reads `issues` from the case; the link tools' read-back uses `GET /issues?testCaseId=`; the 500-issue scan and its "may be incomplete" note go | Keep the scan | The case read is complete; the scan was bounded | backend 132 |
| 10 | Bulk sync | On ≥2.24 `sync_test_cases` sends batches of ≤**200** to QC-Link's sync call (D-4); the per-call cap is 200 on ≥2.24 and stays 100 below. `dryRun` gives the preview; the **more than 50 writes needs `confirmWrites`** rule is unchanged | Keep the per-case diff here | One call per 200 cases; the diff, folders and requirement resolution are QC-Link's | backend 133 FR-4 |
| 11 | Sync labels | Named labels + `source:<id>` when the caller names labels; none sent for an existing case otherwise; `source:<id>` added to cases the dry run reports new (D-1). The sync therefore always runs QC-Link's dry run first | Always send labels (strips others, never `unchanged`) | Label readers still find the cases | assumed — flag for review |
| 12 | Mixed state | Before the **first** server-side sync of a project in a process, run a bounded **adoption pass**: read cases labelled `source:` (≤**20 pages of 100**), and for each row whose `sourceId` is null set `sourceRepo`/`sourceId` by update; report how many; remember per project for the process lifetime. If the cap is reached, **refuse the sync** with instructions (D-2) | Ask the owner to re-run a backend backfill; sync and risk duplicates | The backfill ran once; the MCP kept creating label-only cases after it | assumed — flag for review |
| 13 | Failure codes | Per-case `failed` codes `deleted_match`, `conflict`, `folder_not_found`, `requirement_not_found`, `invalid_custom_properties`, `validation_error` are passed through in plain words, with the code | Collapse to "failed" | The assistant can act on a code | backend 133 FR-4 |
| 14 | Retrying a write | **Never automatically**; a refusal is shown as received | Bounded retry | Same as 128 TD-4 | constitution |
| 15 | Tool counts | **Unchanged**: 15 read, 11 write | New tools | The read cap is reached; every change is a new argument | 131 TD-13 |
| 16 | Startup message | The new features are **not** listed as "unavailable on this QC-Link" at startup: they fall back rather than refuse | List them | Mirrors `tokenIntrospection`; the existing startup text stays as is for a 2.18 QC-Link | version.ts |

### Owner decisions (all `assumed — flag for review`)

| # | Question | Recommendation |
|---|---|---|
| D-1 | Write both the source ID column **and** the `source:<id>` label on create/update/sync, or the column only? | **Both.** Older readers, an older QC-Link and the adoption pass all rely on the label; the cost is one label per case. Revisit when no reader depends on labels. |
| D-2 | For label-only cases, a one-time adoption pass here (bounded to 20 pages), or ask the owner to re-run a backend backfill? | **Adoption pass here**, bounded; refuse with instructions when the bound is hit. A backfill re-run needs backend access and a deploy and can race the MCP. |
| D-3 | `sourceRepo` from `QC_LINK_SOURCE_REPO` defaulting to `innago-functional-cases`, or a required tool argument? | **Configuration value with that default**: it equals the backfill's repository, and nobody has a second repository yet. |
| D-4 | Per-call cap 200 on ≥2.24 (the server's cap), 100 below? | **Yes.** The server enforces 200; below 2.24 the 131 cap stays. |
| D-5 | New argument names `sourceRepo` (on list/get) and `customProperty` (on list)? | **Yes**; they mirror QC-Link's own parameter names. |
| D-6 | On an older QC-Link: fall back, or refuse by name? | **New inputs are refused by name; existing inputs keep working** by today's path. |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 132 (2.23) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

The link tools report what QC-Link says it linked, not what a second read suggests.

**Acceptance criteria**
- AC-1.1 · On contract 2.23 or newer, `link_test_case_requirements` and `link_test_case_issues` send the link or unlink call and read `linked` / `unlinked` and `skipped` from QC-Link's answer; they make **no** read of the case or issue after it.
- AC-1.2 · Each skipped id is reported with its reason in plain words for `not_found`, `deleted`, `other_project`, `already_linked` and `not_linked`; an unrecognised reason is shown as received.
- AC-1.3 · Their local checks (case named exactly one way, requirement keys resolved, issue and case in one project) still run before the call.
- AC-1.4 · A call where nothing linked is reported as nothing linked, not as an error; a 4xx/5xx is shown as received and not retried.
- AC-1.5 · On a QC-Link below 2.23 both tools behave as before, including the read-back.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 132 (2.23) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

A custom-value update is merged by QC-Link, not here.

**Acceptance criteria**
- AC-2.1 · On 2.23 or newer, `update_test_case` (and `sync_test_cases` while it runs its own path, i.e. on 2.23 only; 2.24 sends the whole sync, FR-6) send the named values as `customPropertiesPatch` and no longer read the case to merge; they never send `customProperties` in the same request.
- AC-2.2 · Local validation of type, option and name still refuses a bad value, by field name, before anything is sent.
- AC-2.3 · A value that already equals what the case holds still sends nothing.
- AC-2.4 · A name QC-Link rejects (400 naming the field) is shown as received and nothing is changed.
- AC-2.5 · On a QC-Link below 2.23 the read-and-merge path is unchanged.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 132 (2.23) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

A case's issues are read from the case.

**Acceptance criteria**
- AC-3.1 · On 2.23 or newer `get_test_case` returns the issues the case itself carries (id, issue number, title, status name and category) and makes no read of the project's issues.
- AC-3.2 · The "may be incomplete" note is never shown on 2.23 or newer.
- AC-3.3 · The read-back in the link tools (below 2.23's path, and any call that lists a case's issues) uses the issue list narrowed to that case, paged until complete.
- AC-3.4 · On a QC-Link below 2.23 the bounded scan and its note are unchanged.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 133 (2.24) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

Cases are found and read by their real source ID, and by custom-field value.

**Acceptance criteria**
- AC-4.1 · On 2.24 or newer `list_test_cases` with `sourceId`, `sourceIdPrefix` or `sourceRepo` sends them to QC-Link and returns QC-Link's rows and totals without scanning pages client-side.
- AC-4.2 · `sourceRepo` is a new argument (D-5) that combines with `sourceId` or `sourceIdPrefix`, or alone lists every case from that repository.
- AC-4.3 · `get_test_case` by `sourceId` resolves through QC-Link's filter; none is not found, several are ambiguous naming each key, as today.
- AC-4.4 · Rows and the case read return `sourceRepo` and `sourceId` from the case, not derived from the label.
- AC-4.5 · `customProperty` (name or key → value, at most 5) narrows the list; more than 5 is refused before anything is sent.
- AC-4.6 · Below 2.24, `customProperty` and `sourceRepo` are refused by name with the contract needed; `sourceId`, `sourceIdPrefix` and `label` keep their label-scan behaviour.
- AC-4.7 · `label` (exact) keeps its behaviour on every version.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 133 (2.24) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

A source ID written by this server is a real source ID.

**Acceptance criteria**
- AC-5.1 · On 2.24 or newer `create_test_case` with a `sourceId` sends `sourceRepo` and `sourceId` **and** the `source:<id>` label; `update_test_case` with a `sourceId` does the same.
- AC-5.2 · `sourceRepo` comes from the `QC_LINK_SOURCE_REPO` variable, default `innago-functional-cases`; a blank value falls back to the default; the value in use is named in the tool's answer.
- AC-5.3 · A 409 `SOURCE_ID_EXISTS` from QC-Link is reported as "already exists", names the source ID, creates nothing, and is not retried.
- AC-5.4 · On a QC-Link below 2.24 only the label is written, exactly as before.
- AC-5.5 · Replacing a case's labels never drops the source label (unchanged).

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50, backend 133 (2.24) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

`sync_test_cases` uses QC-Link's bulk sync.

**Acceptance criteria**
- AC-6.1 · On 2.24 or newer a batch of up to **200** cases is sent in one call to QC-Link's sync with the source repository; below 2.24 the cap stays 100 and the existing path runs.
- AC-6.2 · The preview (more than 50 writes) is QC-Link's own dry run: nothing is written, creates are shown without a key, and `confirmWrites` must name the count of cases that would be written.
- AC-6.3 · Each case's outcome (`created`, `updated`, `unchanged`, `failed`) and its changed fields are returned per source ID with totals; a failed case shows its code in plain words (`deleted_match`, `conflict`, `folder_not_found`, `requirement_not_found`, `invalid_custom_properties`, `validation_error`).
- AC-6.4 · Labels the caller names are sent with `source:<id>` added and are authoritative; when the caller names none, `labels` is omitted so an existing case keeps its labels and a repeat is `unchanged`, and a case QC-Link's dry run reports as new is written with `labels` = `[source:<id>]`. `requirements` (ids or keys) and `customProperties` are passed through for QC-Link to resolve and validate.
- AC-6.5 · A refusal (401, 403, 429, 500) stops the call exactly as today, is shown as received, and nothing is retried.
- AC-6.6 · A repeated source ID within the batch is refused before the call, as today.
- AC-6.7 · Sending the same batch twice answers every case `unchanged` the second time.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50 (mixed-state safety) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

A server-side sync never creates a duplicate of a case this server made before it knew about source IDs.

**Acceptance criteria**
- AC-7.1 · Before the first server-side sync of a project in a process, the server reads up to **20 pages of 100** cases labelled `source:` and, for each whose `sourceId` is null, sets `sourceRepo`/`sourceId` (from the label) by update.
- AC-7.2 · The answer reports how many cases were adopted (zero is reported).
- AC-7.3 · The result is remembered per project for the life of the process; a second sync in it makes no adoption read.
- AC-7.4 · When the 20-page cap is reached with cases still unchecked, the sync is **refused** with instructions (narrow the project, or ask for a backend backfill) and nothing is synced.
- AC-7.5 · A row whose label holds a source ID that another case already uses is reported by key and left alone; it does not stop the pass.
- AC-7.6 · A dry-run preview does not run the adoption pass's writes; it reports how many cases would be adopted.
- AC-7.7 · On a QC-Link below 2.24 no adoption pass runs.

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: qc-link-mcp#50 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

The documentation and the assistant's instructions describe the new behaviour.

**Acceptance criteria**
- AC-8.1 · The README tool table names the new arguments (`sourceRepo`, `customProperty`), the behaviours that need 2.23 and 2.24, the 200-case cap and the `QC_LINK_SOURCE_REPO` variable, and its troubleshooting table covers the two new refusals.
- AC-8.2 · `CLAUDE.md` current-state names feature 134, `NEWEST_USED_CONTRACT` 2.24 and the new unit total.
- AC-8.3 · Any tool name or argument listed in the assistant instructions in `src/report.ts` is current; the tool counts remain 15 read and 11 write.
- AC-8.4 · The startup message for a QC-Link on 2.18 is unchanged (TD-16).

## 6. Non-Functional Requirements

### NFR-1: A corpus sync is a handful of requests
- **Category**: Performance
- **Source**: qc-link-mcp#50; backend 133
- **Requirement**: On 2.24, a 200-case sync of all-new cases needs **at most 3 requests** to QC-Link (the sync call, plus the one-time adoption read when the project has no label-only cases), and an identical repeat needs **at most 3** (one sync call; no adoption read). When the adoption pass finds cases to adopt, each adoption is one extra update, counted separately.
- **Verification**: a counting fake in unit tests; the same count on the live walk against a local QC-Link 2.24.

### NFR-2: An older QC-Link is unaffected
- **Category**: Compatibility
- **Source**: `BRD-INTEG-2` §7.1; 106 FR-12
- **Requirement**: Against a QC-Link below 2.23, and below 2.24, every tool sends the same requests and returns the same answers as before this feature. The test doubles report 2.22 by default (the last contract before this feature), so the existing unit suite passes **without edits to any test file**.
- **Verification**: the 423-test suite unchanged and green; a stub QC-Link on 2.18 in the live walk.

### NFR-3: Nothing sensitive is logged and nothing is retried
- **Category**: Security
- **Source**: constitution hard rules 5, 6; 128 TD-4
- **Requirement**: No token or database driver text is logged or returned; QC-Link's refusals are shown as received; no request is retried.
- **Verification**: unit tests over a 500 response with driver-like text and a 429; live read-token refusal.

## 7. Success Criteria

- **SC-1**: The repository's 1,200 cases sync in 6 sync calls, and a second run changes nothing.
- **SC-2**: "Which `TC-POA-LED` cases are synced?" is one list call that QC-Link answers.
- **SC-3**: A link to a requirement that does not exist is answered with the id and "not found" from QC-Link.
- **SC-4**: A QA on QC-Link 2.18 notices no difference.
- **SC-5**: No case is duplicated by the move to server-side sync.

## 8. API Surface

The tools, not endpoints (the endpoints are in §9). No tool is added.

| Tool | Group | What changes | Needs | Requirement |
|---|---|---|---|---|
| `link_test_case_requirements`, `link_test_case_issues` | write | Answer taken from QC-Link's own result (≥2.23) | Tester | FR-1 |
| `update_test_case` | write | `customPropertiesPatch` (≥2.23); native `sourceRepo`/`sourceId` plus label (≥2.24) | Tester | FR-2, FR-5 |
| `create_test_case` | write | Native `sourceRepo`/`sourceId` plus label (≥2.24); 409 reported as exists | Tester | FR-5 |
| `sync_test_cases` | write | QC-Link's bulk sync, ≤200, `dryRun` preview, one-time adoption pass (≥2.24) | Tester | FR-6, FR-7 |
| `get_test_case` | read | Issues from the case (≥2.23); `sourceRepo`/`sourceId` and filter lookup (≥2.24) | Viewer | FR-3, FR-4 |
| `list_test_cases` | read | `sourceRepo`, `customProperty` arguments; server filters (≥2.24) | Viewer | FR-4 |

Configuration: `QC_LINK_SOURCE_REPO` (default `innago-functional-cases`) — FR-5.

Errors: 400 invalid input (named field) · 401 token not accepted · 403 `TOKEN_READ_ONLY`, role or company ·
404 not found · 409 conflict (`SOURCE_ID_EXISTS`, stale version) · 429 reported, not retried.

## 9. QC-Link API surface consumed

`qc-link-mcp` owns no data and touches no database (Constitution VI).

| Capability | QC-Link endpoint | Contract | Requirement | On refusal |
|---|---|---|---|---|
| Link / unlink requirements, result lists | `POST /projects/:pid/test-cases/:id/link-requirements`, `…/unlink-requirements` | 2.23 | FR-1 | surfaced |
| Link / unlink issues, result lists | `POST /issues/:iid/test-cases/link`, `…/unlink` | 2.23 | FR-1 | surfaced |
| Patch custom values | `PUT /projects/:pid/test-cases/:id` (`customPropertiesPatch`) | 2.23 | FR-2 | surfaced |
| A case's issues | `GET /projects/:pid/test-cases/:id` (`issues`), `GET /issues?testCaseId=` | 2.23 | FR-3 | surfaced |
| Source ID filters, custom-field filter | `GET /projects/:pid/test-cases` (`sourceId`, `sourceIdPrefix`, `sourceRepo`, `customProperty[…]`) | 2.24 | FR-4, FR-7 | surfaced; below 2.24 refused by name |
| Source ID on a case | `POST` / `PUT /projects/:pid/test-cases[/:id]` (`sourceRepo`, `sourceId`); 409 `SOURCE_ID_EXISTS` | 2.24 | FR-5, FR-7 | 409 reported as exists |
| Bulk sync | `POST /projects/:pid/test-cases/sync` (`sourceRepo`, `dryRun`, `cases[≤200]`) | 2.24 | FR-6 | surfaced; halts the call |

## 10. Security & Tenancy

- QC-Link enforces company scoping and project roles (Tester for every write here); this server surfaces every refusal (hard rule 5). The local checks only narrow what is sent.
- Writes need a read-write token; a read token is never offered a write tool and is refused by QC-Link.
- The token is never logged or returned. A write is never retried. `QC_LINK_SOURCE_REPO` is a label, not a secret.
- Audit: QC-Link records each change against the user, including one bulk entry per sync.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T2.1 | `src/tools/caseLinks.test.ts` | unit, live |
| FR-2 | T2.2 | `src/tools/customFields.test.ts`, `src/tools/testCaseWrites.test.ts` | unit, live |
| FR-3 | T2.3 | `src/tools/testCases.test.ts`, `src/tools/caseLinks.test.ts` | unit, live |
| FR-4 | T3.1 | `src/tools/testCases.test.ts` | unit, live |
| FR-5 | T3.2 | `src/tools/testCaseWrites.test.ts`, `src/config.test.ts` | unit, live |
| FR-6 | T4.1 | `src/tools/syncTestCases.test.ts` | unit, live |
| FR-7 | T4.2 | `src/tools/syncTestCases.test.ts` | unit, live |
| FR-8 | T5.1 | `src/readme.test.ts`, `src/report.test.ts`, `src/client/version.test.ts` | unit |
| NFR-1 | T4.1, T4.2, T5.V | `src/tools/syncTestCases.test.ts` | unit, live |
| NFR-2 | T1.1, T5.V | whole existing suite, `src/client/version.test.ts` | unit, live |
| NFR-3 | T4.1, T5.V | `src/writeSurface.test.ts` | unit, live |

## 12. Assumptions & Dependencies

- **Depends on**: backend 132 (contract 2.23, merged 2026-11-04) and 133 (contract 2.24, merged; tracking backend#720); features 106, 124, 128, 129, 131.
- **Assumption (verify in T1.1)**: QC-Link reports contract `2.24` once 133 is deployed; the dev QC-Link serves a PR-branch build ahead of `main`, so the live walk is against a **local** 2.24.
- **Assumption (verify in T4.2)**: a `PUT` carrying only `sourceRepo` and `sourceId` is accepted and bumps nothing else; if it bumps the version, the pass sends the version it read.
- **Assumption (verify in T3.1)**: the list filter `sourceRepo` alone is honoured (backend 133 AC-2.3).
- **Assumption**: the backfill's repository (`innago-functional-cases`) is the only one in use; D-3.
- **Risk**: bumping `NEWEST_USED_CONTRACT` to 2.24 changes the default of the test doubles, which would send every existing test down the new path. T1.1 pins the doubles to 2.22 so the existing suite is unedited (NFR-2).

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-04 | — | initial draft, for the owner's review | Backend 132 (2.23) and 133 (2.24) merged; qc-link-mcp#50 asks the MCP to adopt them |
| 0.1.1 | 2026-11-05 | — | status Review → Approved; owner approved D-1..D-6 as recommended (write column and label; bounded adoption pass; `QC_LINK_SOURCE_REPO` default `innago-functional-cases`; cap 200 on ≥2.24; `sourceRepo`/`customProperty` names; new inputs refused by name on older servers) | Owner instruction 2026-11-05 |
| 0.1.2 | 2026-11-05 | FR-6 | AC-6.4 and TD 11: labels preserved when not named; source label added to new cases (found on the live walk: sending `[source:<id>]` for every case dropped other labels and was never `unchanged`) | Live walk on local QC-Link 2.24 |
