---
feature: "138"
slug: mcp-adoption-uses-missing-filter
version: 0.1.1
status: Implemented        # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-11-12   # owner approved in session with decisions as drafted
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-backend   # the API half: 138-source-id-missing-filter (contract 2.28)
sibling_spec: ../qc-link-backend/specs/138-source-id-missing-filter/spec.md
sibling_issue: innago-property-management/qc-link-backend#754
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-12
---

# Specification: The adoption pass asks QC-Link for cases without a source ID

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

`sync_test_cases` runs a one-time **adoption pass** before the first sync of a project in a process
(134 FR-7): cases this server created before source IDs existed hold only a `source:<id>` label, and a
sync would not recognise them and would duplicate them. The pass reads every case labelled `source:`,
keeps those with no source ID, and stops after 20 pages of 100 (134 AC-7.4).

On 2026-11-12 a project of about 4,900 cases (IFC), all of which already had their source ID, was refused:
"This project holds more than 2000 cases labelled "source:…", more than the one-time check … covers, so
nothing was synced." The refusal is correct for what the pass can do and wrong for the project: it paged
through thousands of already-adopted cases to find none.

Backend 138 (contract 2.28) lets QC-Link return only the cases that have no source ID. This feature makes
the pass ask for exactly those, so its cost depends on how many cases need adopting, not on how big the
project is, and the 2,000 cap stops mattering for any project that is already adopted.

## 2. Non-Goals

- **No backend change here** and no backfill request: the API half is backend 138.
- **The adoption writes are unchanged** (what is written, conflicts reported, memo per process): 134 FR-7 AC-7.1–7.3, 7.5, 7.6.
- **No change to the sync call**, its limits or its preview.
- **The bounded pass stays** as the behaviour on a QC-Link below 2.28.

## 3. User Scenarios

### Primary flow
**As a** Tester syncing a large functional-case repository, **I want** the sync to run when the project
is large but already adopted **so that** I am not blocked by a limit that protects nothing.

1. Given QC-Link 2.28 and a 4,900-case project whose cases all have a source ID, when I run `sync_test_cases`,
   then the pass makes one read, finds nothing to adopt, and the sync proceeds.
2. Given 30 label-only cases among 4,900, then exactly those 30 are adopted and reported, and the sync proceeds.
3. Given QC-Link 2.24–2.27, then the pass behaves as today, including the refusal above 2,000 labelled cases.

### Edge cases
- More than 2,000 label-only cases on 2.28: the pass reads them in pages as before and, at the cap, refuses with instructions (the cap now bounds *work to do*, not project size).
- The read fails or is refused: the sync does not run and the refusal is reported, as today.
- A dry-run preview reports how many cases would be adopted and writes nothing (AC-7.6 unchanged).

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| D-1 | How the pass finds label-only cases on 2.28 | Ask for `labels=source:` with `hasSourceId=false`, paged as today | Compare counts of labelled vs source-repo cases | Counts can be offset by column-only cases and prove nothing | session 2026-11-12 |
| D-2 | Below 2.28 | Keep today's bounded scan and refusal | Raise the cap; drop the pass | The cap is the only protection against an unbounded read on an older server | assumed — flag for review |
| D-3 | Contract gate | New `CONTRACT_FEATURES` entry at 2.28; `NEWEST_USED_CONTRACT` 2.28 | Probe by trying the filter | Every other feature gates by version | `src/client/version.ts` |
| D-4 | Page size and cap | Unchanged (100 per page, 20 pages) | Larger | 100 is the backend's maximum | backend pagination |
| D-5 | Defence in depth | Rows returned that already have a source ID are still skipped client-side | Trust the server | An older or stubbed server ignoring the filter must not cause writes | assumed — flag for review |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

On QC-Link 2.28 or newer the adoption pass reads only the cases that have the `source:` label and no source ID.

**Acceptance criteria**
- AC-1.1 · The read sends `labels=source:` and `hasSourceId=false`.
- AC-1.2 · A project whose cases all have a source ID is passed in one read with zero adoptions, whatever its size, and the sync proceeds.
- AC-1.3 · Label-only cases are adopted and reported exactly as 134 AC-7.1/7.2 say.
- AC-1.4 · A returned row that already has a source ID is not written (D-5).

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: 134 AC-7.4/7.7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

The pass keeps its bound, now on cases to adopt rather than on project size.

**Acceptance criteria**
- AC-2.1 · On 2.28, more than 2,000 label-only cases still refuses before any write, with instructions.
- AC-2.2 · On 2.24–2.27 the pass is exactly the 134 pass, refusal text included.
- AC-2.3 · Below 2.24 no pass runs (134 AC-7.7 unchanged).

### FR-3 · v1.0 · Active
**Priority**: Should · **Source**: this feature · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-12)

The refusal tells the user what to do for the case that remains.

**Acceptance criteria**
- AC-3.1 · The refusal above the cap names the number it counts and says whether the QC-Link in use could have narrowed the read (below 2.28: it can after upgrading).

## 6. Non-Functional Requirements

### NFR-1: Request cost
- **Category**: Performance
- **Source**: 134 NFR (at most 3 requests for a 200-case all-new sync)
- **Requirement**: On 2.28 an already-adopted project of any size costs one read for the pass; the 134 budget holds.
- **Verification**: unit test counting requests against a stub; live count on dev recorded in gate evidence.

## 7. Success Criteria

- **SC-1**: `sync_test_cases` against a 4,900-case already-adopted project is no longer refused.
- **SC-2**: Against QC-Link 2.24–2.27 nothing changes.

## 8. API Surface

| Tool | Change | Needs | Requirement |
|---|---|---|---|
| `sync_test_cases` | the adoption read narrows | contract 2.28 (below: unchanged) | FR-1, FR-2 |

No tool is added, removed or renamed; no input changes.

## 9. Data Model

None. The memo of adopted projects (per process) is unchanged.

## 10. Security & Tenancy

No new writes, no new scope: the same token reads the same project. The token's role requirements are unchanged.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | TBD in tasks.md | `src/tools/syncTestCases.test.ts`, `src/tools/caseSupport.test.ts` | unit |
| FR-2 | TBD | same | unit |
| FR-3 | TBD | same | unit |
| NFR-1 | TBD | request-count unit test; live dev count | unit, live |

## 12. Assumptions & Dependencies

- **Depends on**: backend 138 reaching dev (contract 2.28). The MCP change is built and unit-tested against a stub first.
- **Assumption**: IFC's cases all carry their source ID. If the first 2.28 read returns rows, they are adopted, which is the pass working as designed.
- **Amends**: 134 FR-7 (AC-7.4 now applies to label-only cases on 2.28). 134 is re-approved with a version bump when this merges.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-12 | — | initial draft | IFC sync refused by the 2,000-case cap |
| 0.1.1 | 2026-11-12 | — | status Approved → Implemented; built and merged (#71); backend 138 is on dev (contract 2.28) | gates 1-8 closed with evidence; gate 9 not pursued (owner ruling 2026-11-04); a live check of the MCP against dev is owed (needs a dev token) |
