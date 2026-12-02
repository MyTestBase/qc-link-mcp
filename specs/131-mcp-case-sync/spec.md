---
feature: "131"
slug: mcp-case-sync
version: 0.1.4
status: Approved        # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-11-04   # owner approved in session
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: null       # MCP-only. Every capability used already exists in QC-Link's API (R&D 2026-11-04)
sibling_spec: null
sibling_issue: null
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-05
---

# Specification: MCP Case Sync — read cases in full, find them by source ID, move them, push them in bulk, link them, give them custom fields

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

The functional-cases repository holds the team's test cases as files, each with a source ID such as
`TC-POA-LED-001`. An assistant working in that repository keeps QC-Link in step with it through this
server. Its first real use (2026-11-04) found the server gets in the way:

1. Reading a case **hides what the author wrote** — labels, preconditions, source ID, automation status
   and the folder path — so the assistant cannot tell whether a sync worked or compare a case with its file.
2. **Searching cannot find a case by its source ID**, so finding what is already synced means paging the
   whole project.
3. A case that moved in the repository **cannot follow it** in QC-Link.
4. Cases are shown only by the **last folder name**, and a project can hold two folders called "Reports".
5. Persona, module, technique and gap data has **no home** but labels.
6. Pushing a corpus of over 1,000 cases takes **over 1,000 calls**.
7. A case's links to **requirements** (and to **issues**) can be read but not set.

This feature fixes all seven. Reading and finding come first because the sync cannot be trusted
without them (owner priority: items 1 and 2). It continues `BRD-INTEG-2.2` (write surface) and adds
nothing to QC-Link itself — every capability it uses already exists.

New and changed tools are offered under the same rule as feature 128: anything that changes QC-Link is
offered only to a read-write token.

## 2. Non-Goals

- **Deleting anything** — cases, folders, links to nothing, custom fields. Unlinking a requirement or an issue
  from one case is allowed (it deletes neither); everything else stays deferred (owner 2026-11-02).
- Changing the backend or the web app. Gaps found there (below) are filed as their own issues.
- Renaming or moving **folders**. Existing folders are never renamed or moved; a case moves between them.
- Editing or reordering an existing **custom field's definition** (type, options, name). Only creating one.
- Filtering or sorting the list **by a custom field's value** — QC-Link cannot yet.
- Custom fields on requirements, issues or cycles — QC-Link supports them on test cases only.
- Creating issues or requirements. Only linking existing ones.
- Test plans, automation trigger, evidence upload, per-result defects (still `BRD-INTEG-2.2`, remaining).
- Importing from or exporting to Zephyr or any file format (feature 127's web import covers it).

## 3. User Scenarios

### Primary flow
**As a** Tester using an assistant in the functional-cases repository, **I want** the assistant to see
my cases exactly as I wrote them, find and move them by source ID, push them in bulk and link them to
requirements and issues **so that** the repository and QC-Link stay one corpus without hand work.

1. Given a synced case, when the assistant reads it, then it sees title, source ID, labels,
   preconditions, steps, expected result, priority, status, automation status, the **full folder path**
   and its custom-field values — everything its author wrote.
2. Given 1,200 cases in the repository, when the assistant asks which `TC-POA-LED` cases are in QC-Link,
   then it gets exactly those, in one answer, without paging the project.
3. Given a case moved from `Leases/Editor` to `Leases/Renewals` in the repository, when the assistant
   updates the case, then it sits in the new folder, and the answer shows the old and new path.
4. Given a batch of up to 100 cases, when the assistant syncs them, then each is created, updated or left
   as it was, per case, and one bad case does not stop the rest.
5. Given a case covering `REQ-12`, when the assistant links it, then QC-Link shows the coverage; given a
   defect, the case is linked to the issue the same way.
6. Given the project has no "Persona" field, when the assistant defines one and writes values to cases,
   then QC-Link shows them as fields, not labels.

### Edge cases
- A source ID held by **two** cases is reported as ambiguous, never silently updated.
- Two folders with the **same name** under different parents are told apart by their full path.
- A custom field **value that does not fit** its field (a select option that is not offered, a number as
  text) is refused by name, before anything is sent; a **field name the project does not define** is
  refused, not stored.
- A custom-field update **keeps the values the call did not name** (QC-Link would otherwise replace them all).
- A sync batch over 100 cases is refused; one over 50 writes is previewed and needs a confirmation naming the count.
- A requirement or issue that **does not exist or belongs to another project** is reported by name — not
  reported as linked.
- A Viewer, or a read token, is refused and the refusal shown; a read token never sees the write tools.
- A QC-Link older than a capability a tool needs is told so by name, not given unfiltered results.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Backend change | **None.** MCP-only; gaps found are separate backend issues | Add a push-by-source endpoint, a `sourceId` column, a bulk endpoint | Every need is met by existing endpoints; QC-Link's own API stays the authority for authorization and audit. BRD-INTEG-2's `sync_test_cases` endpoint idea is deferred, not rejected | R&D 2026-11-04; user 2026-11-04 |
| 2 | Where the source ID lives | **Stays the `source:<id>` label** (feature 128 TD-5); reads expose it as `sourceId` and show it apart from the other labels | A dedicated column | Changing storage is a backend feature; a label keeps every case already synced valid | 128 TD-5 |
| 3 | Finding by source ID | New `sourceId` (exact) and `sourceIdPrefix` filters and a `label` (exact) filter on `list_test_cases`. QC-Link's label filter is a **substring** match, so the server sends it and **confirms the match itself**, scanning a bounded number of pages and saying when it stopped early | Trust the API's substring result; a new backend filter | Substring would return `TC-POA-LED-1` for `TC-POA-LED-10`; `search` stays title-only and its description says so | R&D 2026-11-04 |
| 4 | Folder path | Derived from the project's folder tree (**one extra read**), returned as `folderId` and `folderPath` (names from the top) on every case read and list row | Return only the leaf; return only `parentId` | The tree already comes whole in one call; the path disambiguates same-named folders and is what the repository stores | user 2026-11-04 |
| 5 | Moving a case | `update_test_case` and `sync_test_cases` accept `folderPath` (missing folders created, existing never renamed or moved) or `folderId`, as `create_test_case` does | A separate move tool | One way to name a folder across all case tools | user 2026-11-04 |
| 6 | Custom fields — definitions | `list_custom_fields` (read) and `define_custom_field` (write, **Project Admin** — QC-Link's rule). Creating is idempotent by the field's key; an existing field is **never edited** | Editing definitions too | Safe and sufficient for persona/module/technique/gap; editing can invalidate stored values (QC-Link does not revalidate) | user 2026-11-04 (scope in) |
| 7 | Custom fields — values | Set as `customProperties`, named by field **name or key**, on create, update and sync. Checked locally against the project's active definitions (type, options, required) before sending. An **update merges** into the values the case already has, sent whole with the version read | Send what the caller names; trust QC-Link's check | QC-Link **replaces** all values on update and **silently stores unknown keys**; both would corrupt a partial update | R&D 2026-11-04 (backend) |
| 8 | Bulk push | One tool, `sync_test_cases`: up to **100** cases per call, each upserted by `sourceId`; per-case outcome `created` / `updated` / `unchanged` / `failed` | Many single calls; a new backend bulk endpoint | Idempotent, resumable after any failure, one answer; sequential-with-small-concurrency stays under the per-token limit | user 2026-11-04 |
| 9 | Bulk safety | **Preview** (counts of would-create / would-update / unchanged, nothing written) when a batch would write more than 50 cases; confirmed by repeating the call with that count, as in 128/129 | No preview | Hard rule 10: a bounded, previewed bulk write | constitution; 129 TD-13 |
| 10 | Requirement links | `link_test_case_requirements`: `add` or `drop` requirements (by key) on one case; verified by **re-reading the case**, and anything not linked is named | Trust the 200 | QC-Link answers 200 even when it skipped an unknown or other-project requirement | R&D 2026-11-04 (backend) |
| 11 | Issue links | `link_test_case_issues`: `add` or `drop` issues (by id, as `list_issues` returns them) on one case; the answer is read back from the issue | Requirement-style key lookup | Issues carry no key; QC-Link's link call also skips unknown ids silently and does not check the case's project | R&D 2026-11-04 (backend) |
| 12 | Which issues a case has | `get_test_case` reads them from the issues side, bounded, and says when the scan stopped early | Omit | QC-Link's case read does not return issues | R&D 2026-11-04 (backend); **assumed — verify filter support in T1.1, flag for review** |
| 13 | Tool counts | **Read 14 → 15** (`list_custom_fields`; the default surface cap is 15, so no slot is left — later reads go through `qc_link_read`). **Write 7 → 11** (cap 15) | Fold custom fields into `get_project` | A definition read is needed before any value write | constitution; R&D 2026-11-04 |
| 14 | Retrying a write | **Never automatically** | Bounded retry | Same as 128 TD-4 | constitution |
| 15 | Contract gating | Read paths used (`labels` filter, case read) are gated through `CONTRACT_FEATURES` when they arrived after contract 1.x, so an older QC-Link is refused by name | Assume support | An older QC-Link ignores an unknown filter and returns everything | version.ts convention |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1, user 2026-11-04 (item 1) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant that reads a test case sees everything its author wrote.

**Acceptance criteria**
- AC-1.1 · `get_test_case` returns the case's title, `sourceId` (when it has one), labels (without the source label), preconditions, description, steps, expected result, priority, status, automation status and its reason, `folderId`, `folderPath`, version number, and requirements covered.
- AC-1.2 · A case with no source ID, no labels or no preconditions is returned with those fields empty, not omitted or invented.
- AC-1.3 · `customProperties` are returned **by field name** with their values; a value whose field the project no longer defines is returned under its stored key and marked unknown.
- AC-1.4 · The issues linked to the case are returned; when the issues read stopped early the answer says it did.
- AC-1.5 · A case of another project or company, or one that does not exist, is refused as not found.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1, user 2026-11-04 (items 2, 6) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can find test cases by source ID or label and tell same-named folders apart.

**Acceptance criteria**
- AC-2.1 · `list_test_cases` with `sourceId: "TC-POA-LED-001"` returns only the case with exactly that source ID; with `sourceIdPrefix: "TC-POA-LED"` returns every case whose source ID starts with it (so `TC-POA-LED-001` and `TC-POA-LEDGER-1`), and not a case that merely holds that text elsewhere in a label, such as `my-source:TC-POA-LED-3`.
- AC-2.2 · `label` returns the cases holding exactly that label, and not a case holding a longer label that contains it.
- AC-2.3 · Every row carries `sourceId`, labels, `folderId` and `folderPath`.
- AC-2.4 · A filtered list says when it stopped scanning before the end of the project, and how many it had checked.
- AC-2.5 · Filters combine with the existing folder, status and priority filters, and the answer's paging and totals describe the confirmed matches.
- AC-2.6 · The tool's description says `search` covers titles only and names the source filters.
- AC-2.7 · Two folders named "Reports" under different parents appear with different `folderPath`s.

### FR-3 · v1.0 · Active
**Priority**: Should · **Source**: user 2026-11-04 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can read a case by its source ID.

**Acceptance criteria**
- AC-3.1 · `get_test_case` accepts exactly one of `testCaseId`, `key`, `sourceId`; none or more than one is refused.
- AC-3.2 · A source ID held by no case is reported not found; held by more than one, reported ambiguous naming each case's key.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: user 2026-11-04 (item 3) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can move a case to another folder.

**Acceptance criteria**
- AC-4.1 · `update_test_case` with `folderPath` (or `folderId`) puts the case in that folder, creating missing folders along the path, and the answer gives the previous and new path.
- AC-4.2 · Naming the folder the case is already in changes nothing and says so.
- AC-4.3 · `folderPath` with `folderId`, or a `folderId` of another project, is refused before anything is sent.
- AC-4.4 · No existing folder is renamed or moved by any call.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: user 2026-11-04 (item 4) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can see, define and fill custom fields on test cases.

**Acceptance criteria**
- AC-5.1 · `list_custom_fields` returns each active field's name, key, type, options, whether required, and default.
- AC-5.2 · `define_custom_field` creates a field of type text, number, select, multiselect, date or boolean; select and multiselect need options, and an option containing a comma is refused.
- AC-5.3 · Defining a field whose key exists returns the existing one and changes nothing.
- AC-5.4 · `create_test_case`, `update_test_case` and `sync_test_cases` accept `customProperties` keyed by field name or key.
- AC-5.5 · A value that does not fit its field, a required field left empty on create, or a name the project does not define is refused naming the field, before anything is sent.
- AC-5.6 · An update that names some fields leaves every other value the case holds as it was.
- AC-5.7 · A caller below Project Admin is refused by `define_custom_field` with QC-Link's refusal shown.

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2, user 2026-11-04 (item 7) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can link a test case to requirements and unlink it.

**Acceptance criteria**
- AC-6.1 · `link_test_case_requirements` with `add` and requirement keys makes the case cover them; the answer lists the requirements the case now covers, read back.
- AC-6.2 · `drop` removes the named requirements from the case only; the requirements and the case remain.
- AC-6.3 · A key that matches no requirement of the project is named as not linked; the others still link.
- AC-6.4 · Adding what is already linked changes nothing and says so.
- AC-6.5 · A case or requirement of another project is refused as not found; a Viewer is refused with QC-Link's refusal shown.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2, user 2026-11-04 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can link a test case to issues and unlink it.

**Acceptance criteria**
- AC-7.1 · `link_test_case_issues` with `add` and issue ids makes each issue list the case; the answer lists the case's issues, read back.
- AC-7.2 · `drop` removes only that link.
- AC-7.3 · An issue that does not exist, or that belongs to another project than the case, is named as not linked, and nothing is linked for it.
- AC-7.4 · Adding what is already linked changes nothing and says so.
- AC-7.5 · A Viewer is refused with QC-Link's refusal shown.

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2.1–2.2.4, user 2026-11-04 (item 5) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

An assistant can push up to 100 cases in one call, creating or updating each by its source ID.

**Acceptance criteria**
- AC-8.1 · Each case needs a `sourceId` and a `title` and may carry everything `create_test_case` accepts, plus `folderPath` or `folderId`, `customProperties` and `requirements` (keys).
- AC-8.2 · A case whose source ID has no case is created; one that has a case is updated in only the fields that differ; one that already matches is `unchanged` and nothing is sent for it.
- AC-8.3 · The answer lists, per source ID, `created`, `updated`, `unchanged` or `failed` with the reason, and totals; one failed case does not stop the rest.
- AC-8.4 · Sending the same batch twice creates nothing the second time (every case `unchanged`).
- AC-8.5 · A batch of more than 100 cases, a repeated source ID within the batch, or a source ID held by two existing cases is refused or marked failed by name before any write for it.
- AC-8.6 · A batch that would write more than 50 cases is previewed — would create, would update, unchanged — writing nothing, and written only when repeated with a confirmation naming the count of writes.
- AC-8.7 · Folders for the batch are created once per path, not once per case.
- AC-8.8 · Nothing a call does is retried automatically; a failed case can be sent again safely.

### FR-9 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.4, 128 FR-4 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-04)

The new write tools are offered only to a read-write token, and everything is documented.

**Acceptance criteria**
- AC-9.1 · A read token is offered `list_custom_fields` and the changed read tools, and none of `sync_test_cases`, `link_test_case_requirements`, `link_test_case_issues`, `define_custom_field`; calling one anyway is refused.
- AC-9.2 · A read-write token is offered all four. Every description starts `CHANGES QC-LINK:`; no name or schema uses delete or remove words.
- AC-9.3 · The README, `CLAUDE.md` and the assistant's instructions in the connection report name the new tools and the new counts (read 15, write 11).
- AC-9.4 · QC-Link's refusals (400, 401, 403, 404, 409, 429) are shown as received; a 429 is reported, not retried.

## 6. Non-Functional Requirements

### NFR-1: A bulk write cannot happen by accident
- **Category**: Security
- **Source**: `BRD-INTEG-2.4`; constitution hard rule 10
- **Requirement**: No write tool is advertised to or runs for a read token; a batch writes at most 100 cases and previews above 50; no tool deletes.
- **Verification**: unit tests over the registry per token permission and the batch bounds; live walk with a read and a read-write token.

### NFR-2: A corpus sync fits inside the per-token allowance
- **Category**: Performance
- **Source**: `BRD-INTEG-2` NFR-3 (scaled)
- **Requirement**: A 100-case batch of new cases completes in under 60 seconds and a second, identical batch in under 10 seconds against QC-Link on dev, staying under 1,000 requests a minute; a 1,200-case corpus is 12 calls.
- **Verification**: timed live run on dev with a throwaway project.

### NFR-3: Answers stay a size a model can read
- **Category**: Usability
- **Source**: `BRD-INTEG-2` NFR-2
- **Requirement**: A sync answer for 100 cases and a case read each stay under 40 KB. A page of the case list is held to the server's existing 25,000-character response bound: rows render one per line, pages of up to about 85 rows fit, and a larger page is truncated with a notice asking for a smaller one.
- **Verification**: unit tests on the largest fixtures; live size check.

### NFR-4: The record is the user's
- **Category**: Observability
- **Source**: `BRD-INTEG-2` NFR-4
- **Requirement**: Every create, update, move and link is recorded against the user in QC-Link as if made in the web app.
- **Verification**: open the changed cases, the history and an issue in the QC-Link web app after the live walk.

## 7. Success Criteria

- **SC-1**: A QA says "show me TC-POA-LED-001"; the answer shows the case as written, including its folder path, labels and preconditions.
- **SC-2**: A QA says "which TC-POA-LED cases are synced?"; the answer lists exactly them with no paging through the project.
- **SC-3**: The repository's 1,200 cases sync in 12 calls and a second run changes nothing.
- **SC-4**: A case moved in the repository is moved in QC-Link; the web app shows it under the new folder.
- **SC-5**: A requirement or an issue the QA names is linked to a case and shown there in the web app; "Persona" appears as a field on the case.
- **SC-6**: A read token cannot make the assistant change anything, and is told why.

## 8. API Surface

The tools, not endpoints (the endpoints are in §9).

| Tool | Group | What it does | Needs | Requirement |
|---|---|---|---|---|
| `get_test_case` (changed) | read | Full case incl. source ID, labels, preconditions, folder path, custom fields, issues; also by `sourceId` | Viewer | FR-1, FR-3 |
| `list_test_cases` (changed) | read | Rows carry source ID, labels, folder path; new `sourceId`, `sourceIdPrefix`, `label` filters | Viewer | FR-2 |
| `list_custom_fields` (new) | read | The project's custom-field definitions for cases | Viewer | FR-5 |
| `update_test_case` (changed) | write | Moves a case (`folderPath`/`folderId`); `customProperties` merged | Tester | FR-4, FR-5 |
| `create_test_case` (changed) | write | `customProperties` | Tester | FR-5 |
| `define_custom_field` (new) | write | Creates a case custom field; never edits one | Project Admin | FR-5 |
| `link_test_case_requirements` (new) | write | `add`/`drop` requirements on a case, read back | Tester | FR-6 |
| `link_test_case_issues` (new) | write | `add`/`drop` issues on a case, read back | Tester | FR-7 |
| `sync_test_cases` (new) | write | Upsert up to 100 cases by source ID; preview above 50 writes | Tester | FR-8 |

Errors: 400 invalid input (named field) · 401 token not accepted · 403 `TOKEN_READ_ONLY`, role or company ·
404 not found · 409 conflict (stale version) · 429 reported, not retried.

## 9. QC-Link API surface consumed

`qc-link-mcp` owns no data and touches no database (Constitution VI).

| Capability | QC-Link endpoint | Contract | Requirement | On refusal |
|---|---|---|---|---|
| Read a case (by id / key) | `GET /projects/:pid/test-cases/:id`, `…/by-key/:key` | 1.x / 2.9 | FR-1, FR-3 | surfaced |
| List / filter cases | `GET /projects/:pid/test-cases` (`labels`, `folderId`, …) | 1.x | FR-2, FR-3, FR-8 | surfaced |
| Folder tree (paths, ensure path) | `GET`/`POST /projects/:pid/test-folders` | 1.x | FR-1, FR-2, FR-4, FR-8 | surfaced |
| Create / update a case (incl. `folderId`, `customProperties`, `expectedVersionNumber`) | `POST` / `PUT /projects/:pid/test-cases[/:id]` | 1.x | FR-4, FR-5, FR-8 | surfaced |
| Custom-field definitions | `GET` / `POST /projects/:pid/custom-fields` | 1.x | FR-5 | surfaced |
| Link / unlink requirements | `POST /projects/:pid/test-cases/:id/link-requirements`, `…/unlink-requirements` | 1.x | FR-6 | surfaced; result verified by re-read |
| Resolve requirement keys | the requirements read used by `get_requirement` | 1.x | FR-6, FR-8 | not found reported per key |
| Link / unlink issues | `POST /issues/:iid/test-cases/link`, `…/unlink` | 1.x | FR-7 | surfaced; result verified by read-back |
| Read issues of a case | `GET /issues` (joins linked cases) | 1.x | FR-1 | scan bounded; reported when partial |
| Token's permission | `GET /users/me/tokens/current` | 2.5 | FR-9 | write tools withheld |

Gaps in QC-Link found while researching, **not fixed here** (each its own backend issue): requirement and
issue links skip unknown ids with a 200; the issue link does not check the case's project; update replaces
all custom values and unknown keys are stored; the case read omits issues; no filter by custom field; no
bulk create.

## 10. Security & Tenancy

- QC-Link enforces company scoping and project roles (Tester for cases and links, Project Admin for field
  definitions); this server surfaces every refusal (hard rule 5). The checks it makes itself —
  custom-field values, issue/requirement project membership — only **narrow** what is sent and add no capability.
- Writes need a read-write token; a read token is refused by QC-Link and never offered the tools (FR-9).
- The token is never logged or returned. A write is never retried.
- Audit: QC-Link records each change against the user (NFR-4).

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1 | `src/tools/testCases.test.ts`, `src/mappers/entities.test.ts` | unit, live |
| FR-2 | T1.2 | `src/tools/testCases.test.ts` | unit, live |
| FR-3 | T1.1 | `src/tools/testCases.test.ts` | unit, live |
| FR-4 | T2.1 | `src/tools/testCaseWrites.test.ts` | unit, live |
| FR-5 | T3.1, T3.2 | `src/tools/customFields.test.ts`, `src/tools/testCaseWrites.test.ts` | unit, live |
| FR-6 | T4.1 | `src/tools/caseLinks.test.ts` | unit, live |
| FR-7 | T4.2 | `src/tools/caseLinks.test.ts` | unit, live |
| FR-8 | T5.1 | `src/tools/syncTestCases.test.ts` | unit, live |
| FR-9 | T6.1 | `src/writeSurface.test.ts`, `src/registry.test.ts`, `src/readme.test.ts` | unit, live |
| NFR-1 | T5.1, T6.1 | `src/writeSurface.test.ts` | unit, live |
| NFR-2 | T6.V | live timing on dev | live |
| NFR-3 | T1.2, T5.1 | fixture size tests | unit, live |
| NFR-4 | T6.V | live walk in the web app | live |

## 12. Assumptions & Dependencies

- **Assumption (verify in T1.1)**: QC-Link's issue list can be read in a way that finds a case's issues
  (it joins linked cases; a filter by case is **not confirmed**). If only a project-wide scan is possible the
  read is bounded and says so (TD-12); if even that fails, AC-1.4 is dropped and the spec returns to Review.
- **Assumption**: `PUT` on a case accepts `folderId` and `customProperties` and honours
  `expectedVersionNumber` (read in the backend 2026-11-04; **proved on the live walk**).
- **Assumption**: requirement keys resolve through the existing requirements read; the exact lookup is fixed in T4.1.
- **Depends on**: features 106 (read surface), 124 (token introspection), 128 (write group, write client,
  `source:` label), 129 (confirmation convention).
- **Follow-ups (backend issues, not tasks here)**: the QC-Link gaps listed in §9 were filed as
  qc-link-backend#712–#716 and **fixed by backend feature 132** (tracking #717, merged 2026-11-04 as #718, API contract
  2.23): link results (#712), `customPropertiesPatch` (#713), `issues` on a case and `testCaseId` on the issue list
  (#714), the docs (#716). Still open: a first-class source ID, bulk upsert and custom-field filtering (#715, planned
  as backend feature 133; merged 2026-11-05 as #722, contract 2.24). **This feature did not use 132's or 133's additions**;
  feature `134-mcp-adopt-132-133` (qc-link-mcp#50, merged 2026-11-05 as #53) adopts them behind a contract gate.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-04 | — | initial draft, for the owner's review | Feedback from the functional-cases repo's first use of the MCP; owner added issue/requirement linking and custom fields to scope |
| 0.1.0 | 2026-11-04 | — | status Approved | Owner: "131 is Approved. start work on it" |
| 0.1.4 | 2026-11-05 | — | §12 follow-ups updated: backend 133 merged (contract 2.24) and 134 (qc-link-mcp#53) adopts 132 and 133; the sentence "does not yet use 132's additions" is now history. No requirement changed | Backend 133 and MCP 134 merged 2026-11-05 |
| 0.1.3 | 2026-11-04 | — | §12 follow-ups updated: the backend gaps are filed (#712–#716) and fixed by backend feature 132 (contract 2.23); adoption is #50. No requirement changed | Backend 132 merged the same day |
| 0.1.2 | 2026-11-04 | NFR-3 | NFR-3 clarified: the case-list page is bounded by the existing 25,000-character response bound (about 85 rows), not 40 KB. Behaviour unchanged | Found on the live walk of T5.1: a 100-row page was truncated (announced) |
| 0.1.1 | 2026-11-04 | FR-2 | AC-2.1 clarified: a prefix is a literal starts-with, so it also matches `TC-POA-LEDGER-1`; the exclusion it claimed was wrong. Behaviour unchanged | Found while writing the AC-2.1 test (T1.2) |
