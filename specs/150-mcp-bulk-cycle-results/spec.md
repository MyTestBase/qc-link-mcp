---
feature: "150"
slug: mcp-bulk-cycle-results
version: 0.2.1
status: Approved            # Draft → Review → Approved → Implemented → Deprecated
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-backend   # FR-1 needs a backend call; backend half is specced separately (same NNN)
sibling_spec: null       # backend sibling spec for FR-1 not written yet
sibling_issue: null      # innago-property-management/qc-link-frontend#NN
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-12-14   # 0.2.0 approved in session after the review fixes
owner: vishal.tyagi@taazaa.com
last_updated: 2026-12-14
---

# Specification: Bulk cycle cases and bulk results at scale in the MCP

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

A QA running a large round of testing through the assistant hits the same ceilings every time: adding
a few hundred cases to a cycle takes one lookup per case and at most 100 cases per call; cases can only
be added by naming each one, though the assistant can already find them by folder, label or source id; a finished run of more than 200 results must be split by hand; and "mark everything left
in this folder as skipped" has no tool at all.

This feature removes those ceilings for four jobs, without relaxing any safeguard: **(1)** resolving
many case keys at once, **(2)** adding cases to an existing cycle by selection, **(3)** recording
results above 200 in one request from the user's side, and **(4)** applying one result to a filtered
set of cases of an open cycle. It extends `BRD-INTEG-2` §2.2 (write). Only (1) needs QC-Link to change
(a backend sibling spec with the same number); (2) to (4) use routes that already ship.

## 2. Non-Goals

- **No delete of any kind.** A result is never removed; a case dropped from a cycle is the existing,
  unchanged flow (preview, confirm by count, never a case that has a result).
- **No change to closed-cycle rules.** A closed cycle stays read-only for cases and for results.
- **No import from CI or Playwright reports.** Mapping a report to cases is a later feature.
- **No new access.** Every action needs the same QC-Link role the user already has in the UI; a read
  token still sees none of these tools.
- **No change to how a single result, or a small cycle, is recorded today.** Calls that use none of the
  new inputs behave exactly as before.

## 3. User Scenarios

### Primary flow
**As a** Tester, **I want** to put a few hundred cases into a cycle and record their results in a few
calls **so that** a regression round is not limited by how many cases one call can hold.

1. Given an open cycle, when I ask to add all cases in a folder with label `regression`, then the
   assistant shows how many cases that is and which are already in the cycle, and changes nothing until
   I confirm that count.
2. Given 450 results from a finished run, when I ask the assistant to record them, then one request
   records all 450 and answers with one merged outcome per case.
3. Given an open cycle with 120 cases not yet run, when I ask to mark the remaining cases of one folder
   as skipped, then I am shown the count and the cases, and confirm it before anything is written.

### Edge cases
- A key that matches no case is reported, not fatal; the rest proceed.
- The selection matches nothing, or everything is already in the cycle: nothing is changed, and it says so.
- A closed cycle, a read token, or a role that may not record results: refused by name, nothing sent.
- One chunk of a large recording fails: earlier chunks stay recorded, the answer says exactly which
  cases were and were not recorded, and re-sending the same run is safe (duplicates change nothing).
- An older QC-Link without the new lookup: the earlier per-key path is used and a very large key list is
  refused with the contract level that lifts the limit.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | How to resolve many keys at once | A new backend lookup of many keys in one request; MCP uses it when the server's contract has it | Keep one request per key; a case-list `keys` filter | One request is the whole gain; a filter would still need paging at hundreds of keys | assumed — flag for review |
| 2 | Selecting cases to add | The filters `list_test_cases` already has: folder, one label, source id or prefix, source repository, status, priority, title text, custom field (0.2.0: a requirement filter does not exist and is not added) | A new selection language; a requirement filter | The user already knows these; no new vocabulary | assumed — flag for review |
| 3 | Ceiling for a selection | Refuse above 1,000 cases per call, naming a narrower filter | Unlimited | One confirmed action must stay reviewable | assumed — flag for review |
| 4 | Large result recording | The tool splits into server-sized requests and merges outcomes; the cycle is read once before and once after | Ask the caller to split | The split is mechanical and error-prone for a model | assumed — flag for review |
| 5 | Chunk failure | Stop at the first failed chunk, keep earlier ones, report both sets | Continue past failures | A later chunk could depend on the cause of the failure; re-send is safe | assumed — flag for review |
| 6 | Bulk status on a filtered set | Uses the existing bulk-update route; preview first, confirm by count | A new backend route | The route ships and already checks the role | assumed — flag for review |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-14)

Case keys given to a cycle tool are resolved in one request, not one request per key, when the QC-Link
server supports it.

**Acceptance criteria**
- AC-1.1 · Given QC-Link at or above the contract that adds the lookup, when `update_test_cycle_cases` is given 100 keys, then exactly one lookup request is made for all of them, and keys with no case are reported as not found.
- AC-1.2 · Given an older QC-Link, when the tool is given keys, then the earlier per-key path is used and behaviour is unchanged.
- AC-1.3 · Given more than 100 keys on an older QC-Link, then the call is refused before anything is sent, naming the contract level that lifts the limit.
- AC-1.4 · Given QC-Link at the new contract, then up to 200 keys per call are accepted (the lookup's own limit) and more is refused before anything is sent.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-14)

Cases can be added to an open cycle by selection (folder, one label, source id or prefix, status, priority, title text), and
the addition is previewed and confirmed by count before anything changes.

**Acceptance criteria**
- AC-2.1 · Given an open cycle and a selection matching 300 cases of which 40 are already in the cycle, when the tool is called without a confirmed count, then nothing is changed and the answer shows 260 to add, 40 already present, and the count to repeat.
- AC-2.2 · Given the same call repeated with the shown count, then the 260 cases are added and the answer states the cycle's new case count.
- AC-2.3 · Given a selection above 1,000 cases, then it is refused, nothing is changed, and a narrower filter is suggested.
- AC-2.4 · Given a closed cycle, then it is refused by name and nothing is sent.
- AC-2.5 · Given a selection matching nothing, or everything already in the cycle, then nothing is changed and the answer says so.
- AC-2.6 · Given a selection the search could not read to the end (its scan stopped early), then it is refused and a narrower filter is suggested; a count that may be short is never shown as the count.
- AC-2.7 · Given a confirmed call whose selection or whose cycle membership has changed since the preview (even with the same count), then nothing is changed and the answer says it changed; the write is built from the cycle as read just before it, so a case another person added meanwhile is kept.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-14)

`record_test_results` accepts more results than one QC-Link request holds and records them all, with one
merged outcome per result.

**Acceptance criteria**
- AC-3.1 · Given 450 results for an open cycle, when recorded, then they are sent in as few requests as the server allows, the cycle is read once before and once after, and the answer lists one outcome per result in the order given.
- AC-3.2 · Given a failure in the second of three chunks, then the third is not sent, the first stays recorded, and the answer lists which results were recorded, which failed (in the failing request; they may or may not have been recorded, and sending the run again is safe) and which were not sent.
- AC-3.3 · Given the same 450 results sent again by the same user with the same statuses and no differing client ids, then every one is reported as a duplicate and nothing changes; a key that appears twice in one call is refused before anything is sent.
- AC-3.6 · Given more than 2,000 results, then the call is refused before anything is sent and says to split it.
- AC-3.4 · Given a closed cycle, then nothing is sent and the refusal names the cycle.
- AC-3.5 · Given 200 results or fewer, then behaviour and output are unchanged from today, except that a key given twice in one call is now refused (AC-3.3).

### FR-4 · v1.0 · Active
**Priority**: Should · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-14)

One status can be applied to the cases of an open cycle that match a filter, previewed and confirmed by
count before anything is written.

**Acceptance criteria**
- AC-4.1 · Given an open cycle and the filter "folder F, not yet run", when called without a confirmed count, then nothing is changed and the answer lists the cases and their count.
- AC-4.2 · Given the call repeated with the shown count, then the status is applied to exactly those cases and the cycle's totals after the write are reported.
- AC-4.3 · Given a case that already has a result, then it is left alone unless the call explicitly says to include recorded cases, and the answer counts those it skipped.
- AC-4.4 · Given a closed cycle, a read token, or a role that may not record results, then the call is refused by name and nothing is sent.
- AC-4.5 · Given a filter matching nothing, then nothing is changed and the answer says so.
- AC-4.6 · Given a filter matching more than 1,000 executions, then it is refused and a narrower filter is suggested.
- AC-4.7 · Given automated results in the cycle, then they are left out of the preview and counted as skipped, because QC-Link refuses a whole request that contains one; a "case" here means one execution row of a manual case (a case with several configurations counts once per configuration, and the preview says so).
- AC-4.8 · Given a confirmed call whose matching set changed since the preview, then nothing is changed and the answer says so.

## 6. Non-Functional Requirements

### NFR-1: Request count
- **Category**: Performance
- **Source**: BRD-INTEG-2 §2.2
- **Requirement**: adding 100 keys makes at most 3 requests besides the cycle write on a supporting server (was 100 lookups); recording 1,000 results makes exactly 5 recording requests.
- **Verification**: unit tests counting requests through a fake client; one live count against a QC-Link at the new contract.

### NFR-2: No silent partial change
- **Category**: Reliability
- **Source**: BRD-INTEG-2 §2.2
- **Requirement**: every call that can change more than one case either changes exactly what its preview showed or says which part was and was not changed.
- **Verification**: a failure-injection test per tool (chunk failure, cycle closed between preview and confirm).

## 7. Success Criteria

- **SC-1**: A Tester puts 300 cases into a cycle in two calls (preview, confirm) instead of four or more calls and 300 lookups.
- **SC-2**: A 1,000-result run is recorded with one request from the user's side.
- **SC-3**: No call changes a closed cycle or deletes anything.

## 8. API Surface

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| POST | many-keys lookup under `/projects/:id/test-cases` (new, backend sibling) | required | Viewer | FR-1 |
| GET | `/projects/:id/test-cases` (existing filters) | required | Viewer | FR-2, FR-4 |
| PUT | `/projects/:id/test-cycles/:id` | required | Tester | FR-2 |
| POST | `/projects/:id/test-cycles/:id/results` | required | Tester | FR-3 |
| POST | `/projects/:id/test-cycles/:id/executions/bulk-update` | required | Tester | FR-4 |

Error cases: 400 bad filter or too many items; 403 wrong role (surfaced by name); 404 unknown cycle or case; 409 closed cycle.

## 9. QC-Link API surface consumed

Every tool above calls only the endpoints in section 8, over HTTP, as the token's user. A refusal (401, 403, 404, 409) is returned to the caller by name and never retried or masked. The new many-keys lookup is used only when the server's contract level has it.

## 10. Security & Tenancy

- This server enforces nothing: QC-Link already requires the Tester role to change a cycle or record results, and the Viewer role to read cases. A refusal is shown, not hidden.
- A cross-company id is a 404 from QC-Link and is surfaced as such.
- The write tools stay registered only for a read-write token. No new delete; the write client's delete allow-list is unchanged.
- Results recorded by `record_test_results` are marked as made through the assistant, as today. A bulk status by filter (FR-4) goes through QC-Link's bulk route, which records it as a manual bulk change by the user with no assistant marker; that is how QC-Link records it, and this server does not change it.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T4.1, T4.V | `src/tools/cycleCaseWrites.test.ts` | unit, integration, live |
| FR-2 | T2.1, T2.V | `src/tools/cycleCaseWrites.test.ts` | unit, integration, live |
| FR-3 | T1.1, T1.2, T1.V | `src/tools/resultWrites.test.ts` | unit, integration, live |
| FR-4 | T3.1, T3.V | `src/tools/cycleBulkStatus.test.ts` | unit, integration, live |
| NFR-1 | T1.1, T4.1 | same | unit, live |
| NFR-2 | T1.1, T2.1, T3.1 | same | unit |

## 12. Assumptions & Dependencies

- **Depends on**: a backend sibling spec (same number 150) adding the many-keys lookup and a contract bump; FR-1 is gated on it, FR-2 to FR-4 are not.
- **Assumption**: the existing recording route keeps its 200-result limit; if it is raised, the tool follows the advertised limit.
- **Assumption**: the existing bulk-update route accepts a list of executions and one status; to be confirmed in the plan against its current validation, including whether it refuses a closed cycle itself (this server also refuses locally).
- **Assumption**: tool counts stay within the registry caps, or the cap is raised in this spec's plan as earlier features did.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-12-14 | — | initial draft | owner asked for MCP bulk-cycle improvements after reviewing the current tools |
| 0.1.1 | 2026-12-14 | — | status Approved by the owner, decisions as drafted | approval recorded |
| 0.2.0 | 2026-12-14 | FR-1 | key limit 200 stated (AC-1.4) | review finding |
| 0.2.0 | 2026-12-14 | FR-2 | requirement filter removed (it does not exist); incomplete-scan refusal and changed-since-preview check added | review: filter list was false, counts could be short, races |
| 0.2.0 | 2026-12-14 | FR-3 | 2,000 ceiling and duplicate-key refusal stated | review: ceiling had no requirement |
| 0.2.0 | 2026-12-14 | FR-4 | 1,000 ceiling, automated rows excluded, changed-since-preview check, audit marker stated | review: backend refuses automated rows and has no cap |
| 0.2.0 | 2026-12-14 | — | status Approved by the owner | approval recorded |
| 0.2.1 | 2026-12-14 | — | clarified AC-3.2 (failed vs not sent) and AC-3.5 (repeated key is the one exception) | review finding; behaviour as approved |
