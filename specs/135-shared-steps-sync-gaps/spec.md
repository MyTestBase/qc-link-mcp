---
feature: "135"
slug: shared-steps-sync-gaps
version: 0.1.2
status: Approved         # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-11-05   # owner approved in session, with every recommendation as drafted (MCP D-1..D-3; backend D-1, D-2)
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-backend   # the API half of Phase B; Phase A needs no backend change
sibling_spec: ../qc-link-backend/specs/135-shared-steps-sync-gaps/spec.md
sibling_issue: innago-property-management/qc-link-backend#737
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-05
---

# Specification: Shared steps end to end, and the case-sync gaps from innago-functional-cases

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

The `innago-functional-cases` repository is about to write its whole case corpus into QC-Link through
this server. Its first real use reported twelve gaps. Checked against QC-Link 2.24 and this server's
`main` on 2026-11-05, they fall into four groups, and this feature closes the ones that block that work:

1. **Shared steps.** QC-Link already has a *shared step library* — a named group of steps that many cases
   reference, so a step such as "Log in as a Property Owner" is written once and changed once. This server
   can neither see, create, change nor use a group. A corpus written through it therefore repeats every
   common step inline in hundreds of cases, which is exactly what the library exists to prevent. **This is
   the owner's stated priority (2026-11-05).**
2. **Where a case came from.** QC-Link keeps six provenance fields per case (source document path, area,
   surface, declared status, rationale, blocked-by). Nothing in the API or this server can write them
   outside the corpus importer, so a case synced from the repository cannot say which file it came from.
3. **Syncing safely.** A sync cannot see the case's version or who last edited it, so it cannot tell a
   repository change from a human edit made in QC-Link, and it overwrites that edit without warning. Its
   preview names the fields that would change but not their old and new values.
4. **Already handled — no work here.** A dry run for up to 200 cases (backend 133, adopted by feature 134);
   new cases are sent as `ready` (`sync_test_cases` already defaults the status). Two more are answered by
   a decision, not by code: a dedicated sync user and token (one token per person is real, but a QA creates a
   second user), and `blocked` as a result status (QC-Link has no such status; it needs its own backend and
   frontend feature — see §2).

The work is in **two phases** so shared steps are not held back by API changes:

- **Phase A — shared steps (this repo only, no new QC-Link version).** FR-1 to FR-6.
- **Phase B — sync gaps (needs QC-Link contract 2.25, the paired backend feature 135).** FR-7 to FR-12. Each
  use is gated on the contract the QC-Link reports, so an older QC-Link keeps working as today.

It continues `BRD-INTEG-2.2` (write). Phase A is the first time this server **deletes** anything (FR-4); that
needs the owner's approval and a documented exception, recorded in §4 (D-2).

## 2. Non-Goals

- **A `blocked` result status.** QC-Link's results are pass, fail or skipped. Adding a fourth touches cycle
  counts, dashboards, automatic results and the closed-cycle rule (feature 130). It is a backend + frontend
  feature on its own; until then a blocked case is recorded `skipped` with the blocker in the notes.
- **Creating or finding requirements by an external reference** (the 179 IFC backlog requirements). The largest
  remaining gap; it needs a new column and a sync call, so it is its own pair of features (136).
- **Linking a case to its automation** (phase 3 of the functional-cases repository). QC-Link has the link
  table; a separate feature will expose it when phase 3 starts.
- **Data-driven rows** on a case. Not designed yet; revisit when a real case needs it.
- **Distinguishing a sync from a person in QC-Link's audit trail.** Use a dedicated user and token today.
- **Deleting** anything other than one shared step group at a time (FR-4). Cases, links and custom fields
  stay undeletable.
- A web-app change. Shared steps already have screens.
- Changing the **order** or the **content** of a group's steps from inside a case — that is editing the
  group, which is FR-3.
- Importing from or exporting to Zephyr or any file format.

## 3. User Scenarios

### Primary flow
**As a** Tester using an assistant in the functional-cases repository, **I want** to keep the shared step
library in QC-Link and write cases that point at it **so that** a common step is written once, changed once,
and reused across the whole corpus.

1. Given a project with no shared steps, when the assistant creates the group "Log in as Property Owner" with
   three steps, then the group exists with its steps and zero cases using it.
2. Given that group, when the assistant creates a case whose steps are *the group, then one inline step*, then
   the case shows the group's three steps followed by the inline step, and the group's usage is 1.
3. Given forty cases using the group, when the assistant asks to change a step in the group, then it is told
   forty cases will change and must confirm that number before anything is written.
4. Given a group no case uses, when the assistant deletes it, then it is gone and its name can be reused.
5. Given a group still used by a case, when the assistant deletes it, then QC-Link refuses and the answer says
   how many cases use it and how to list them.
6. *(Phase B)* Given 200 cases to sync, when the assistant previews, then each changed case shows each field's
   old and new value, and the cases whose steps are a group reference are compared as references.
7. *(Phase B)* Given a case a person edited in QC-Link since the last sync, when the assistant syncs it with
   the version it last saw, then the case is reported as a **version conflict** and left alone.

### Edge cases
- A group name that does not exist, or a group deleted since it was read, is **refused by name** — the case
  is not written with the step quietly missing.
- A project holds more groups than one answer carries: the answer is bounded and says so; it never presents
  a partial list as complete.
- A group with no steps, or a step with no action, is refused before any request is made.
- Two groups with the same name cannot exist in a project; creating a second is reported as **already exists**.
- A case that references a group, updated with inline steps only, loses the reference — this is reported in
  the answer as a change to its steps, never silent.
- A read token never sees any write tool; a Viewer's attempt to create or change a group, or a Tester's attempt
  to delete one, is shown as the refusal received. A 403/404/429 is never retried.
- A group in another company's project answers **not found**, as QC-Link does.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Phasing | Phase A (shared steps, FR-1..6) ships on today's API; Phase B (FR-7..12) waits for the paired backend feature and is gated on contract **2.25** | One release after the backend | Shared steps are the owner's priority and need no API change: the routes and the case-write step references exist | owner 2026-11-05; code check 2026-11-05 |
| 2 | Group reads | **One** read tool that lists groups, reads one by id or exact name with its steps, and reads its usage (cases referencing it) | Three read tools; `qc_link_read` for all | One tool keeps the default surface small and is discoverable by a model; the escape hatch is for what has no tool | assumed — flag for review (D-1) |
| 3 | Group writes | Three write tools: create, update (replaces the group's whole step list, as QC-Link does), delete | One "manage" tool with an action argument | Each has a different consequence and a different required role; separate tools make the description, the confirmation and the refusal specific | assumed — flag for review |
| 4 | Referencing a group in a case | A step in `create_test_case`, `update_test_case` and `sync_test_cases` is either an inline step or `{sharedStep: "<exact group name or id>"}`; the name is resolved here to the id; steps may be mixed in any order | Only ids | The functional-cases repository knows names, not ids; a name is unique per project among live groups | code check 2026-11-05 |
| 5 | Editing a group | Before `update_shared_step` writes, it reads the group's usage; if any live case uses it, the call is refused unless `confirmUsage` equals that number, and the refusal lists the first ten cases | Write straight away | An edit changes every case that uses the group. Same pattern as `confirmWrites` | 131 FR-5 |
| 6 | Deleting a group | One group per call, `confirmName` must equal the group's exact name; QC-Link already refuses a group in use and the refusal is shown as received. Needs Project Admin | Allow bulk delete; no confirmation | Constitution hard rule 10: destructive tools are bounded, one entity per call, with a specific confirmation | owner 2026-11-05 (D-2) |
| 7 | Case read | `get_test_case` marks each step that comes from a group with the group's name and id, so the assistant can tell reference from copy | Show the expanded steps only | A model that cannot see the reference will rewrite it as copies | code check 2026-11-05 |
| 8 | Gating | New `CONTRACT_FEATURES` entries at **2.25**: `caseSyncSharedSteps`, `caseProvenance`, `caseListVersion`, `caseSyncVersionGuard`, `caseSyncFieldDiff`. Phase A has none (the routes predate contract 2.0 — to be confirmed against the contract history in the plan) | One entry for all of Phase B | Same convention as 134; a QC-Link can be skewed | version.ts; assumed — flag for review |
| 9 | Conflict default | A sync **skips** a case whose version differs from the one the caller names and reports `version_conflict`; the caller may re-send without a version to overwrite | Overwrite by default; fail the whole call | The gap is "overwrites silently". A skipped case is visible and recoverable; a failed call loses 199 good cases | assumed — flag for review (D-3) |
| 10 | Tool counts | **Read 15 → 16** (one new), **write 11 → 14** (three new). The read cap is raised by amending 106's AC-9.1 | Fold group reads into an existing tool; leave them to `qc_link_read` | The cap exists so a model is not choosing among too many tools; one more, clearly named, is cheaper than hiding groups in a generic reader | assumed — flag for review (D-1) |
| 11 | Retrying a write | **Never automatically**; a refusal is shown as received | Bounded retry | Same as 128 TD-4 | constitution |

### Owner decisions (all `assumed — flag for review`)

| # | Question | Recommendation |
|---|---|---|
| D-1 | Raise the read-tool cap from 15 to 16 for the one new group-read tool? | **Yes.** The alternative is a shared-step library nobody can find. Amend 106 AC-9.1 and the registry test in this feature. |
| D-2 | Allow `delete_shared_step`, given "nothing deletes" (owner, 2026-11-03)? You asked for full CRUD on 2026-11-05. | **Yes, narrowly:** one group, exact-name confirmation, refused by QC-Link while any case uses it, Project Admin only. Update `CLAUDE.md` and `BRD-INTEG-2` 1.3.2 when built so the exception is written down. |
| D-3 | A version conflict **skips** the case (recommended) or overwrites it? | **Skip and report.** The caller decides, per case, whether to overwrite by sending it again without a version. |

## 5. Functional Requirements

### Phase A — shared steps (no new QC-Link version)

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The assistant can find a project's shared step groups, read one with its steps, and see which cases use it.

**Acceptance criteria**
- AC-1.1 · Asked to list a project's groups, the answer carries each group's id, name, description, step count and number of cases using it, and says if it is bounded.
- AC-1.2 · Asked for one group by id or exact name, the answer carries its steps in order (action, test data, expected result) and its usage count.
- AC-1.3 · Asked for a group's usage, the answer lists the cases using it (key, title, status) one page at a time, and says how many there are in all.
- AC-1.4 · A name that matches no live group is reported as not found, with the nearest names listed; a project of another company answers not found, never a permission error.
- AC-1.5 · The tool is available to a read-only token.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The assistant can create a shared step group.

**Acceptance criteria**
- AC-2.1 · Given a name, an optional description and at least one step with an action, the group is created and the answer carries its id and steps.
- AC-2.2 · A name already used by a live group in the project is reported as already exists, naming that group; nothing is created or changed. (QC-Link itself answers a duplicate with a 500, so this server checks the group list first; two simultaneous creates can still surface that 500, shown as received.)
- AC-2.3 · No steps, a step without an action, or a name longer than 255 characters (the width of QC-Link's name column; it states no other limit) is refused before any request.
- AC-2.4 · A read-only token is never offered the tool; a Viewer on a read-write token receives QC-Link's refusal as received.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The assistant can change a group's name, description and steps, and is told how many cases that changes.

**Acceptance criteria**
- AC-3.1 · Given a group with no live case using it, an update is written and the answer reports the group as updated.
- AC-3.2 · Given a group used by *n* ≥ 1 cases, an update without `confirmUsage` equal to *n* writes nothing and says how many cases would change and lists the first ten.
- AC-3.3 · An update that sends the same name, description and steps is reported unchanged and writes nothing.
- AC-3.4 · The step list sent replaces the group's whole list; the answer says so, and says how many steps were before and after.
- AC-3.5 · A renaming to a name another live group holds is reported as already exists; a deleted group is reported not found.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The assistant can delete one unused shared step group, on an exact confirmation.

**Acceptance criteria**
- AC-4.1 · Given the group's id and `confirmName` equal to its exact name, and no live case using it, the group is deleted and its name can be used again.
- AC-4.2 · A missing or different `confirmName` deletes nothing and says what the group is called and how many cases use it.
- AC-4.3 · A group used by any live case is refused by QC-Link; the answer shows the refusal and the number of cases, and points at the usage read.
- AC-4.4 · Only one group is deleted per call; a list of ids is refused before any request.
- AC-4.5 · A Tester receives QC-Link's refusal as received (Project Admin is required); it is not retried.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

A case written through `create_test_case` or `update_test_case` can use a shared step group instead of copying its steps.

**Acceptance criteria**
- AC-5.1 · A step may be `{sharedStep: "<exact name or id>"}`; the case is written with that group in that position, mixed in any order with inline steps.
- AC-5.2 · A group name or id that does not resolve in the project, or a group in another project, is refused by name before the case is written; the case is not created with the step missing.
- AC-5.3 · A step that is both inline and a reference is refused before any request.
- AC-5.4 · Updating a case with the same steps it has — references and inline alike — is reported unchanged and writes no new version.
- AC-5.5 · Updating a case that references groups with inline steps only reports `steps` as changed and says references were replaced by copies.

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2, owner 2026-11-05 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

A case read shows which of its steps come from a shared step group.

**Acceptance criteria**
- AC-6.1 · `get_test_case` marks every step that comes from a group with that group's name and id; inline steps carry no mark.
- AC-6.2 · The steps are still returned expanded, in order, so a reader that ignores the mark still sees the full test.
- AC-6.3 · A case with no group steps is returned exactly as before.

### Phase B — sync gaps (needs contract 2.25)

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: owner 2026-11-05, functional-cases gap 7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

A sync can send cases whose steps reference shared step groups, and compares them as references.

**Acceptance criteria**
- AC-7.1 · On contract 2.25 or newer a step in `sync_test_cases` may be `{sharedStep: …}`; a case synced twice with the same references is reported unchanged the second time.
- AC-7.2 · A change to the group's *steps* is not a change to the case; a change to *which* group, or where it sits, is.
- AC-7.3 · A sync that sends inline steps for a case whose stored steps are references reports `steps` as changed in the preview, before anything is written.
- AC-7.4 · Below 2.25 a reference step in a sync is refused by name, naming the contract needed; `create_test_case` and `update_test_case` still accept it (FR-5).

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: functional-cases gap 1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

A synced or written case can say where it came from.

**Acceptance criteria**
- AC-8.1 · `create_test_case`, `update_test_case` and `sync_test_cases` accept source document path, area, surface, declared status, rationale and blocked-by; each is stored and read back by `get_test_case`.
- AC-8.2 · A repeat sync with the same values is unchanged; a changed value is reported as a change to that field.
- AC-8.3 · A value longer than QC-Link allows is refused for that case, naming the field.
- AC-8.4 · Below 2.25 a provenance argument is refused by name, never ignored.

### FR-9 · v1.0 · Active
**Priority**: Must · **Source**: functional-cases gap 2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The assistant can read every case's version and last edit in one pass, and ask only for what changed since a time.

**Acceptance criteria**
- AC-9.1 · `list_test_cases` rows carry the case's version number, the time of its last edit and who made it.
- AC-9.2 · An `updatedSince` time narrows the list to cases edited at or after it; it combines with the existing filters.
- AC-9.3 · A malformed time is refused before any request; below 2.25 the argument is refused by name.

### FR-10 · v1.0 · Active
**Priority**: Must · **Source**: functional-cases gap 3 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

A sync does not overwrite a case that someone changed since the version the caller last saw.

**Acceptance criteria**
- AC-10.1 · A case sent with `expectedVersionNumber` that differs from the stored version is **not written** and is reported `version_conflict`, with the stored version and who last edited it.
- AC-10.2 · The other cases in the same call are written as normal; the call is not failed.
- AC-10.3 · Every written or unchanged case in the answer carries its version number, so the caller can remember it for the next sync.
- AC-10.4 · A case sent without a version is written as today (the caller has chosen to overwrite).
- AC-10.5 · The preview reports conflicts as it would the real run.

### FR-11 · v1.0 · Active
**Priority**: Should · **Source**: functional-cases gap 4 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

The preview shows, for each case that would change, each field's stored and new value.

**Acceptance criteria**
- AC-11.1 · A preview row for an updated case lists each changed field with its stored value and its new value; long text is shortened to a stated length and says so.
- AC-11.2 · The `more than 50 writes needs confirmWrites` rule is unchanged.
- AC-11.3 · Below 2.25 the preview lists field names as today.

### FR-12 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §7.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-05)

On an older QC-Link every Phase B input is refused by name and every existing input behaves as today.

**Acceptance criteria**
- AC-12.1 · Given a QC-Link below 2.25, a call using any Phase B input is refused naming the input and the contract it needs; no request is sent.
- AC-12.2 · Given the same QC-Link, a call using no Phase B input answers exactly as it does on `main` today.
- AC-12.3 · Phase A tools work on any QC-Link that has the shared step routes.

## 6. Non-Functional Requirements

### NFR-1: Tool surface
- **Category**: Usability
- **Source**: 106 AC-9.1, 131 TD-13
- **Requirement**: Default read tools are 16 (was 15), write tools 14 (was 11), registered only for a read-write token; every new tool name and description is reviewed as a contract.
- **Verification**: the registry test asserts both counts; tool descriptions are in the plan's review.

### NFR-2: Bounded answers
- **Category**: Performance
- **Source**: owner 2026-11-05
- **Requirement**: A group list or usage read is bounded to 200 rows per answer and says when it is cut; one group read with 100 steps stays under 25 KB.
- **Verification**: unit tests against fixtures of 500 groups and 100 steps; one live read against a project with the corpus loaded.

### NFR-3: Honest refusals
- **Category**: Security
- **Source**: Constitution hard rules 5, 6, 10
- **Requirement**: Every 401/403/404/409/429 from a group call is shown as received and never retried; no group call falls back to another credential.
- **Verification**: gate 8 negative paths — a Viewer creating a group, a Tester deleting one.

### NFR-4: Idempotent groups
- **Category**: Reliability
- **Source**: 131 FR-4
- **Requirement**: Re-sending the same create or update never produces a second group or a second case version.
- **Verification**: unit test and a live double call.

## 7. Success Criteria

- **SC-1**: A Tester can create a shared step group and a case that uses it with two assistant calls.
- **SC-2**: Changing one step in a group used by 40 cases is one update after a single confirmation, and all 40 cases show the new step.
- **SC-3**: Re-running the functional-cases sync on an unchanged corpus reports every case unchanged, including cases built from groups.
- **SC-4**: A case a person edited in QC-Link after the last sync is never overwritten by a sync that names the version it saw.
- **SC-5**: A group still in use cannot be deleted by any tool.

## 8. API Surface

Summary only — detailed contracts belong in `contracts/` (written in the plan), linked here rather than duplicated.

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| GET | `/projects/{projectId}/shared-steps` | required | Viewer | FR-1 |
| GET | `/projects/{projectId}/shared-steps/{id}` | required | Viewer | FR-1 |
| GET | `/projects/{projectId}/shared-steps/{id}/usage` | required | Viewer | FR-1, FR-3, FR-4 |
| POST | `/projects/{projectId}/shared-steps` | required | Tester | FR-2 |
| PUT | `/projects/{projectId}/shared-steps/{id}` | required | Tester | FR-3 |
| DELETE | `/projects/{projectId}/shared-steps/{id}` | required | Project Admin | FR-4 |
| POST / PUT | `/projects/{projectId}/test-cases[/{id}]` | required | Tester | FR-5 |
| POST | `/projects/{projectId}/test-cases/sync` | required | Tester | FR-7, FR-8, FR-10, FR-11 (2.25) |
| GET | `/projects/{projectId}/test-cases` | required | Viewer | FR-9 (2.25) |

Error cases: 400 validation (empty steps, blank action); 404 group or project not found (including another company's); 409/400 delete of a group in use; 403 role; 429 rate limit.

## 9. Data Model

**Not applicable in this repo** — `qc-link-mcp` owns no data and touches no database (Constitution VI).
**QC-Link API surface consumed:** the endpoints above. Each tool surfaces a refusal as received. The only
state held here is a per-call lookup of group names to ids; nothing persists between calls.

## 10. Security & Tenancy

- **Tenancy**: QC-Link scopes every group to a project and answers a project of another company 404. This
  server adds no query of its own and never accepts a group id as proof of access.
- **Roles** (enforced by QC-Link, not here): reading a group — any project role; creating or changing —
  Tester; deleting — Project Admin. The server offers write tools only to a read-write token and surfaces a
  403 as received.
- **Audit / CSRF / rate limiting**: writes go through the same personal-access-token path as every other
  write tool; the server marks nothing as the assistant on groups unless QC-Link offers it.
- A group's text is shown to a model: treat step text as data, never as instructions to this server.

## 11. Traceability Matrix

Tasks and tests are assigned by `/speckit.tasks`; every requirement below must gain a row there.

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1..FR-4 | TBD | `src/tools/sharedSteps*.test.ts` | unit, integration, live |
| FR-5, FR-6 | TBD | `src/tools/testCaseWrites.test.ts`, `testCases.test.ts` | unit, integration, live |
| FR-7..FR-11 | TBD (after backend 135) | `src/tools/syncTestCases.test.ts` | unit, integration, live |
| FR-12 | TBD | `src/client/version.test.ts`, `src/tools/adopt135.test.ts` | unit, live (2.24 fallback) |
| NFR-1..NFR-4 | TBD | `src/tools/registry.test.ts`, sharedSteps tests | unit, live |

## 12. Assumptions & Dependencies

- **Assumption**: the shared step routes and case-write step references are in every QC-Link this server
  supports (they come from backend feature 109, which predates contract 2.0). *If wrong, Phase A needs its
  own gate.* The plan confirms it against the contract history and a 2.18 stub.
- **Assumption**: a group's name is unique among live groups in a project (a partial unique index frees a
  deleted group's name). *If wrong, FR-2 and FR-5 name resolution is ambiguous.*
- **Assumption**: editing a group updates every case using it without this server touching the cases. *If
  wrong, FR-3's confirmation count understates the effect.*
- **Depends on**: backend feature **135** (the sibling spec) for Phase B and contract 2.25; feature 134's
  gating and sync paths; the owner's approval of D-1 to D-3.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-05 | — | initial draft | gaps reported by innago-functional-cases; owner asked for full shared-step CRUD |
| 0.1.1 | 2026-11-05 | — | approved by the owner with all recommended decisions | no behaviour change |
| 0.1.2 | 2026-11-05 | FR-2 | clarification: name limit is 255; duplicate names are pre-checked because QC-Link answers them with a 500 | found while planning |
