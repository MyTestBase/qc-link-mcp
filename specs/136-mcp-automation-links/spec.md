---
feature: "136"
slug: mcp-automation-links
version: 0.2.2
status: Implemented         # 0.2.2 (2026-11-11): Implemented by owner ruling in session ("mark spec completed"); merged as #63 (1578c297); the live walk through a real MCP client is WAIVED by the owner and registered as qc-link-mcp#64; gate 9 not pursued (2026-11-04). 0.2.0 (2026-11-11): Approved by owner ruling in session — D-1, D-2, D-3 all as recommended, the owner's in-session ruling being the human approval (Constitution Principle III rule 4). Draft → Review → Approved → Implemented → Deprecated.
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-frontend   # the UI half: create/edit parity and the Verify result table
sibling_spec: ../../../qc-link-frontend/specs/136-automation-links-ui-parity/spec.md
sibling_issue: innago-property-management/qc-link-frontend#395
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-11
---

# Specification: MCP Automation Links, Coverage and Status-vs-Link Warnings

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW. No frameworks, no
> table names, no endpoints in this document's requirements (the API surface section is a summary of
> the contract, not a design).
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

Tracker: `innago-property-management/qc-link-mcp#62`. Paired frontend feature: `136-automation-links-ui-parity`
(same number, per the workspace pairing rule); the backend needs **no** change (§12).

## 1. Overview

A QA working in the `innago-functional-cases` workspace can already ask Claude to create and edit test
cases in QC-Link, and to say *whether* a case is automated (`automationStatus`: `not_automated`,
`automated`, `partially_automated`, `manual_only`, `on_hold`, `blocked`). What Claude cannot do is say
**which automated test** the case is covered by. That is the **automation link**: a case's pointer to a
case id in a registered automation repository (for Innago, `innago-playwright`). Without it a case says
"automated" while QC-Link has no way to show it, verify it, count it or run it. The workspace's own
design notes list this as an open gap (`docs/qc-link-sync.md`, gap 8, "Phase 3, not designed").

On the dev project `inn-fun-cases`, 1 of 4,666 cases is linked (checked 2026-11-11). The link, its
verification (`valid` / `stale` / `unverified`), the project's coverage figure and the list of
unautomated cases all exist in QC-Link and its API; the MCP server reaches none of them.

This feature lets the assistant **read** a case's or a project's links and coverage, **add and remove**
a link, **ask QC-Link to verify** links, and **set links together with a case** when it creates,
updates or syncs one. It also **warns** when a case's status and its links disagree. It satisfies the
remaining automation-link part of `BRD-INTEG-2.2` (write) and `BRD-INTEG-2.1` (read), under the
decisions of `BRD-INTEG-2` §7 (self-hosted, stdio, REST API only).

**Status and links are the caller's statements, never inferred (owner ruling, 2026-11-11):** the
server never sets or changes `automationStatus` because of a link, and never adds or removes a link
because of a status. It only says when the two look inconsistent.

## 2. Non-Goals

- **Inferring or changing `automationStatus`.** Warnings only (owner ruling, 2026-11-11). A valid link
  on a case marked `automated (fixme)` is legitimate; status is a person's intent.
- **Registering repositories, setting access tokens, or the scheduled-verification switch.** Those stay
  in the QC-Link UI (Project Owner). No tool here handles a GitHub credential.
- **Running automation** (dispatch, batches, re-run failed) and test plans — still `BRD-INTEG-2.2` items
  not built.
- **Deleting a case, a repository or a run.** The only removal added is a single link (D-1).
- **Importing or reconciling an automation repository's corpus** (feature 113's link plans and import).
  Coverage and gaps are *read*; bulk mapping is not offered here.
- **Mapping other repositories' ids.** `in-playwright-mock` and `innago-performance` are not registered
  on dev; ids that came from them are not linkable here (§12, Appendix A).
- **Any backend or frontend change.** Both are separate features/specs (the frontend half is paired).
- **Choosing which repository a case belongs to.** The caller names the repository; the server does not guess.

## 3. User Scenarios

### Primary flow
**As a** Tester (the QC-Link role that may change links), **I want** to tell Claude "this case is
automated by `TC-PO-EXP-0015` in `innago-playwright`" and have the case's status and its link set
together, **so that** QC-Link shows, verifies and counts the automation instead of only labelling it.

1. Given a read-write token and a project with `innago-playwright` registered, when Claude calls
   `link_automation` for a case with repository `innago-playwright` and case id `TC-PO-EXP-0015`, then
   the link exists and the result says so; asking again changes nothing and says it already existed.
2. Given a functional-cases workspace run that syncs 200 cases, when the sync payload names an
   `automationLinks` entry for some cases, then each case is written and each link reported per case; a
   link that cannot be made does not fail its case.
3. Given a case marked `automated` that has no link, when Claude reads or writes it, then the result
   carries a warning saying so, and nothing is changed.
4. Given a read-only token, when Claude asks which cases are linked or what the coverage is, then it
   answers; when it asks to link, unlink or verify, it is refused before any request, naming the token.

### Edge cases
- The repository slug is not registered in the project → refused in words, listing the registered slugs; nothing written.
- The case id is not `TC-<AREA>-NNNN` (for example the three-digit `TC-FIN-PLACEPAY-030`) → refused locally, naming the rule.
- The repository cannot be read by QC-Link (no access token and no GitHub App) → `verify_automation_links`
  reports that repository as not checked and says why; no link's state is changed (QC-Link guarantees this).
- A case already has a link to the same repository and id → idempotent, nothing created.
- A link write in a `sync_test_cases` dry run → nothing is written; the preview lists the links that would be made.
- A closed cycle, a deleted case or a case in another project → QC-Link's refusal is shown as received.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| T-1 | Where the API contract is gated | **No new contract version.** The routes exist today; the server uses them without a version gate and shows an older QC-Link's 404 as "this QC-Link does not support automation links" | Invent a `CONTRACT_FEATURES` entry at a number | No backend change ships with this feature, so there is no version to gate on; a made-up one would be a lie | assumed — flag for review |
| T-2 | Link identity | A link is the pair (case, repository slug + automation case id). The caller gives the slug; the server resolves the repository by the project's registered list | Ask for a repository id | Callers know slugs; QC-Link's own API takes the slug | backend 112 FR-2 |
| T-3 | Id check | The server refuses an id that does not match `^TC-[A-Z0-9]+(?:-[A-Z0-9]+)*-\d{4}$` before any request, saying "uppercase area segments and exactly four digits" | Let QC-Link refuse | A local refusal names the rule and costs no request, and the same rule applies in a bulk sync of hundreds | backend 112 AC-2.4 |
| T-4 | A link failure inside a case write | Never fails the case. The case is written, the link outcome is reported on that case's row | Roll the case back | A link depends on a registry a person may not have set up; losing a case write for it is worse than a reported miss | assumed — flag for review |
| T-5 | Status vs link | **Warn only** | Infer status from links; refuse inconsistent writes | Owner ruling | user 2026-11-11 |
| T-6 | Verify needs write permission | `verify_automation_links` is a write tool, offered only to a read-write token | Offer it to a read token | QC-Link records each link's state, so its own read-only token rule refuses it | backend `tokenPermission.ts` audit |
| T-7 | Tool names | New tools use the verbs already used here (`link_`, `unlink_`, `verify_`, `list_`, `get_`) | Prefix `automation_` on all | Matches `list_test_cases`, `create_test_case` | 106/128 convention |

### Owner decisions (decided 2026-11-11, in session — all three as recommended)

| # | Question | Recommendation |
|---|---|---|
| D-1 | **DECIDED: yes, narrowly (owner ruling 2026-11-11, in session).** **`unlink_automation` is a second delete in a server that says "nothing deletes except one thing".** Approve a narrow exception (one link per call; never a case, repository or run), amending 128 AC-6.4, `CLAUDE.md` and `BRD-INTEG-2` 1.3.2 as 135 D-2 did for shared steps? | **Yes, narrowly**: one link per call, the link's own id confirmed back, Tester role, QC-Link refuses what the caller may not change. Without it a wrong link can only be corrected in the UI |
| D-2 | **DECIDED: one real tool, cap 16→17 (owner ruling 2026-11-11, in session).** **The read-tool cap** (16, `src/tools/registry.ts`). Three new reads (links, coverage, gaps) would make 19. Raise it (106 AC-9.1 amended, as 135 did 15→16) or serve some through `qc_link_read`? | List links as a real tool (17), serve coverage and gaps through `qc_link_read` with the paths written in the tool descriptions. If you prefer all three as tools, say so and the cap becomes 19 |
| D-3 | **DECIDED: per case (owner ruling 2026-11-11, in session).** Does the sync payload carry links per case, or is a separate bulk-link call preferred for the 1,199-case corpus? | Per case (`automationLinks` on each), within the existing ≤200-cases-per-call sync |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.1) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

`list_automation_links` returns a case's automation links, or every link in a project, each with its repository slug, automation case id, verification state, stale reason, successor, resolved document path and last-verified time.

**Acceptance criteria**
- AC-1.1 · Given project `inn-fun-cases` on dev, when called with the project only, then it returns the project's links; the one existing link reads `TC-PO-EXP-0015`, repository `innago-playwright`, state and path as QC-Link holds them.
- AC-1.2 · Given a case, identified by id, key or `sourceId`, when called with it, then only that case's links are returned; a case with none returns an empty list and says so.
- AC-1.3 · A read-only token may call it; a Viewer may call it.
- AC-1.4 · Every row says `verificationState` is `unverified` when it has never been verified, and the result states how many are unverified, so "no stale links" is never presented as "all verified".
- AC-1.5 · A project with no links returns an empty list, not an error.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.2) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

`link_automation` adds a link from a test case to an automation case id in a registered repository, and asking again for the same link creates nothing and returns the existing one.

**Acceptance criteria**
- AC-2.1 · Given a registered repository `innago-playwright` and id `TC-PO-EXP-0015`, when called for a case with neither link, then the link is created and the result names the repository, the id and the case.
- AC-2.2 · Given the same call repeated, then nothing is created and the result says `alreadyLinked: true` with the existing link.
- AC-2.3 · An id not matching the automation case id rule (T-3) — for example `TC-FIN-PLACEPAY-030` (three digits) or `TC-po-exp-0012` (lower case) — is refused before any request, the message quoting the rule and one valid example. The id is never repaired.
- AC-2.4 · A repository slug not registered in the project is refused in words, listing the registered slugs, before anything is written.
- AC-2.5 · A read-only token is refused before any request, naming the token's permission; a Viewer's refusal from QC-Link is shown as received.
- AC-2.6 · A case may be named by id, key or `sourceId` (exactly one); more or fewer is refused.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.2); D-1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

`unlink_automation` removes exactly one automation link and never a case, a repository or a run (owner decision D-1, decided 2026-11-11).

**Acceptance criteria**
- AC-3.1 · Given a link on a case, when called with the case and that link's repository and id, then that link is removed and the case, its status and its other links are unchanged.
- AC-3.2 · Given no such link, then nothing is removed and the result says so (not an error).
- AC-3.3 · The write client's delete accepts only the automation-link path of one case; any other path is refused locally, so no other delete path is added to any tool.
- AC-3.4 · A read-only token is refused before any request. Removing the case's last link does not change its `automationStatus` (T-5).

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.1); D-2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

The project's automation coverage and its automation gaps can be read: how many cases are linked, per repository, and which cases are not.

**Acceptance criteria**
- AC-4.1 · Given `inn-fun-cases` on dev, then the coverage read returns `totalTestCases` 4,666, `linkedTestCasesCount` 1 and the per-repository breakdown as QC-Link states them (checked 2026-11-11: 1 linked, 0.02%).
- AC-4.2 · The gaps read is bounded: it returns a page and says how many more exist; it never returns a whole 4,666-case project in one reply.
- AC-4.3 · A read-only token and a Viewer may read both.
- AC-4.4 · How they are delivered (named tools, or through `qc_link_read`) follows owner decision D-2 (decided: `list_automation_links` is a tool; coverage and gaps go through `qc_link_read`); either way the tool descriptions state the path.

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.2) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

`verify_automation_links` asks QC-Link to re-check the project's links against the automation repositories and reports, per repository, what was checked, and what could not be read and why.

**Acceptance criteria**
- AC-5.1 · Given a readable repository, then the result carries counts of links checked, valid and stale, and the repositories read — the same figures QC-Link returns, unaltered.
- AC-5.2 · Given an unreadable repository (no access token, no GitHub App), then that repository is reported as not checked with QC-Link's reason, the links in it are reported as "not checked", and the result says no link state changed.
- AC-5.3 · It is offered only to a read-write token (T-6); a read token gets a refusal naming the permission, before any request.
- AC-5.4 · A Tester or above may run it; a Viewer's refusal from QC-Link is shown as received.
- AC-5.5 · After it runs, the stale links are listed by case key and automation id (up to a stated bound, with the remainder counted).

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §3.1 (2.2), `BRD-INTEG-2.2.1`/`.2` · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

`create_test_case`, `update_test_case` and `sync_test_cases` accept an optional list of automation links (`automationLinks`: each a repository slug and an automation case id) and set them together with the case, reporting each case's link outcome and never failing a case because of a link (T-4).

**Acceptance criteria**
- AC-6.1 · Given `create_test_case` with `automationLinks: [{repo:"innago-playwright", caseId:"TC-PO-EXP-0015"}]`, then the case is created, the link made, and the result lists `links: [{repo, caseId, outcome:"linked"}]`.
- AC-6.2 · Given a link that is refused (unregistered repository, id off the rule, QC-Link refusal), then the case is still written, and its row carries `outcome:"not_linked"` with the reason.
- AC-6.3 · Ids off the rule and unregistered slugs are detected for the whole payload **before** any case is written, and reported per case, so a 200-case sync does not discover the problem 150 cases in. The cases are still written (T-4); only the bad links are skipped.
- AC-6.4 · `update_test_case` adds the named links and **never removes** a link it was not told to; an `automationLinks` list is a set of links to ensure, not the case's full list. Removal is `unlink_automation` only.
- AC-6.5 · A `sync_test_cases` dry run writes nothing and lists the links each case would gain or already has.
- AC-6.6 · A re-sync of a case whose links already exist reports `outcome:"unchanged"` and writes nothing.
- AC-6.7 · A call carrying no `automationLinks` behaves exactly as it did before this feature; no existing tool's other arguments or results change.
- AC-6.8 · With a read-only token these tools are not offered at all (unchanged); `automationLinks` is therefore never accepted from one.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: owner ruling 2026-11-11 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

When a case is read or written, the server reports — and only reports — where its automation status and its links look inconsistent.

**Acceptance criteria**
- AC-7.1 · A case with `automationStatus` `automated` or `partially_automated` and **no** link carries the warning `automated_without_link`.
- AC-7.2 · A case with a link and `automationStatus` `not_automated` carries `link_on_not_automated`.
- AC-7.3 · A case with a `stale` link carries `stale_link`, with the stale reason and, for `superseded`, the successor id.
- AC-7.4 · A case with a link `valid` and an automation line saying `fixme` is **not** warned about by this server (the server cannot see the line); the guidance in Appendix A tells the caller to say so in `automationStatusReason`.
- AC-7.5 · No tool changes `automationStatus` or any link as a result of a warning. A write whose arguments are unchanged writes the same case before and after this feature.
- AC-7.6 · Warnings never refuse a write and never fail a sync row; they appear on the result only.
- AC-7.7 · A case with no automation link and `automationStatus` `manual_only`, `on_hold`, `blocked` or `not_automated` carries no warning.

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2.2 (never exceed the user's own access) · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-11-11)

Every refusal QC-Link gives for an automation call is shown as received, and the new write tools are offered only to a read-write token.

**Acceptance criteria**
- AC-8.1 · Given QC-Link's 403, 404, 409 or 422 for any automation call, then the message and code are shown unaltered with a statement of what changed (nothing, or which cases were written).
- AC-8.2 · Given an older QC-Link without automation routes (404 on the project's links), then the tool says "this QC-Link does not offer automation links" and nothing else was attempted.
- AC-8.3 · The write tools list adds `link_automation`, `unlink_automation` and `verify_automation_links` only for a read-write token; a read token's tool list is unchanged.
- AC-8.4 · No tool accepts, stores, logs or returns a repository access token.

## 6. Non-Functional Requirements

### NFR-1: Bounded replies and request counts
- **Category**: Performance
- **Source**: BRD-INTEG-2 NFR; 134/135 precedent
- **Requirement**: A `sync_test_cases` call of 200 cases with `automationLinks` on every case makes at most one registered-repository lookup and at most one links read for the whole call, one case lookup for each case that names links (a link is created under a case's id, which a sync row does not carry), then one link write per link actually needed. Any list reply (links, gaps) is capped at 100 rows with a remaining count.
- **Verification**: a unit test counts requests against a stub QC-Link for a 200-case payload; a live walk against `inn-fun-cases` on dev.

### NFR-2: No credential and no hidden write
- **Category**: Security
- **Source**: BRD-INTEG-2 §7.3; Constitution VI
- **Requirement**: Nothing here handles a GitHub credential. A dry run, a read, a refused call and a refusal by QC-Link each make no state-changing request.
- **Verification**: request log assertions in unit tests; token and path leakage test over every new tool's output.

### NFR-3: Tool surface stays small
- **Category**: Usability
- **Source**: 106 AC-9.1; D-2
- **Requirement**: Read tools do not exceed the cap as decided in D-2; the write tools added are exactly three. Each description states what it changes in its first words (`CHANGES QC-LINK: …`) like the existing write tools.
- **Verification**: the registry tests count both lists.

## 7. Success Criteria

- **SC-1**: A QA can say "link `TC-PO-EXP-0015` to this case" and, in the QC-Link Automation view, the case shows the link, verified, with its document path.
- **SC-2**: A 200-case sync from `innago-functional-cases` that names links lands every case and shows, per case, whether its link was made — and no case is lost because a link was refused.
- **SC-3**: After a sync, "which cases are marked automated with no link" is one question with one answer, and the answer is a warning list, not a silent change.

## 8. API Surface

Consumed, not defined here (no backend change). All under the QC-Link API the server already calls.

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| GET | `/api/v1/projects/:projectId/test-cases/:testCaseId/automation-links` | required | Viewer | FR-1 |
| GET | `/api/v1/projects/:projectId/automation/links` | required | Viewer | FR-1 |
| POST | `/api/v1/projects/:projectId/test-cases/:testCaseId/automation-links` | required, read-write token | Tester | FR-2, FR-6 |
| DELETE | `/api/v1/projects/:projectId/test-cases/:testCaseId/automation-links/:linkId` | required, read-write token | Tester | FR-3 |
| GET | `/api/v1/projects/:projectId/automation/coverage` | required | Viewer | FR-4 |
| GET | `/api/v1/projects/:projectId/automation/gaps` | required | Viewer | FR-4 |
| GET | `/api/v1/projects/:projectId/automation/repositories` | required | Viewer | FR-2, FR-6 (slug list) |
| POST | `/api/v1/projects/:projectId/automation/links/verify` | required, read-write token | Tester | FR-5 |

Error cases (shown as received, FR-8): 401 expired/rejected token; 403 insufficient role or read-only token; 404 project, case or link not found, or an older QC-Link without the routes; 409 a closed cycle context; 422 an invalid automation case id or an unregistered repository.

## 9. Data Model

**Not applicable in this repo** — `qc-link-mcp` owns no data and touches no database (Constitution VI).
QC-Link API surface consumed:

| Tool | Calls | On refusal |
|---|---|---|
| `list_automation_links` | the two link GETs | the refusal, shown as received |
| `link_automation` | repository list, then the link POST | unregistered slug and id-off-rule are refused locally |
| `unlink_automation` | the link list, then the link DELETE | as received |
| coverage / gaps | the two GETs | as received |
| `verify_automation_links` | the verify POST, then the links GET | as received; no state claimed changed |
| `automationLinks` on create/update/sync | repository list once, links read once, link POST per link needed | per-case outcome, case unaffected |

## 10. Security & Tenancy

- **Company-owned data:** none held here. QC-Link scopes every call to the caller's company and project; a case in another company is a 404, never a 403, and is shown so.
- **Roles:** the API requires Tester to add, remove or verify a link and Viewer to read. This server enforces nothing; it shows QC-Link's refusal as received (Constitution VI). The write tools are offered only to a read-write token as a convenience, not as the control.
- **Mutations:** link creation, removal and verification are audited and rate limited by QC-Link; the per-token limit applies. No CSRF applies to a token-authenticated call.
- **Credentials:** none are handled (AC-8.4).

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | to be planned | `src/tools/automationLinks.test.ts` | unit, live walk |
| FR-2 | to be planned | `src/tools/automationLinks.test.ts` | unit, live walk |
| FR-3 | to be planned | `src/tools/automationLinks.test.ts`, `src/client/writeClient.test.ts` | unit |
| FR-4 | to be planned | `src/tools/automationCoverage.test.ts` | unit, live walk |
| FR-5 | to be planned | `src/tools/automationLinks.test.ts` | unit, live walk |
| FR-6 | to be planned | `src/tools/automationLinksInWrites.test.ts` | unit, live walk |
| FR-7 | to be planned | `src/tools/automationWarnings.test.ts` | unit |
| FR-8 | to be planned | `src/tools/automationLinks.test.ts` | unit |
| NFR-1 | to be planned | `src/tools/automationLinksInWrites.test.ts` | unit, live walk |
| NFR-2 | to be planned | `src/tools/automationLinks.test.ts` | unit |
| NFR-3 | to be planned | `src/tools/registry.test.ts` | unit |

## 12. Assumptions & Dependencies

- **Depends on:** QC-Link's automation routes as they exist at contract 2.25 (backend features 112 and 113, `Implemented`); backend `tokenPermission.ts` (a read-write token may call any route its owner could; a read token only safe methods and a short list of POSTs, none of which is a link route).
- **Depends on:** a repository registered in the project (`innago-playwright` on dev) and, for verification to read anything, an access token or the GitHub App on it — set in the UI, outside this feature. Checked 2026-11-11: with the token set, verification of the one link returned `valid` with resolved path `docs/manual-test-cases/propertyOwner/expenses.md`.
- **Assumption:** the automation case id rule (T-3) stays four digits; if QC-Link relaxes it, the local check must follow (it is one constant).
- **Assumption (ids):** the playwright corpus uses `TC-<AREA>-NNNN` for all 2,117 ids; 1,199 functional-cases cases carry `Source-ref: playwright:<same id>` (Appendix A). Cases whose ids come from `in-playwright-mock` (1,208) or `innago-performance` (448) are not linkable until those repositories are registered.
- **Dependency, not blocking:** the paired frontend feature (`136-automation-links-ui-parity`) shows the same links; the two halves do not depend on each other to function.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-11-11 | — | initial draft | owner request 2026-11-11 (status-vs-link warn only; both frontend changes) |
| 0.2.2 | 2026-11-11 | status | `Implemented`: built and merged (#63, `1578c297`); `BRD-INTEG-2` 1.5.0 recorded in backend #747. No requirement changed. **Waived by the owner (in session, 2026-11-11):** the live walk of the tools through a real MCP client — registered as qc-link-mcp#64, every `live` gate stays `[!]` in `tasks.md`. Evidence instead: the API behaviour the tools assume (409 duplicate with no `code`, 422 `AUTOMATION_CASE_ID_INVALID`, 422 `AUTOMATION_REPOSITORY_NOT_REGISTERED`, link/read/unlink/read on a scratch case, `automationStatus` unchanged by linking) confirmed on dev via a browser session, not the tools. A functional case suite is still owed | owner ruling 2026-11-11 (in session) |
| 0.2.1 | 2026-11-11 | NFR-1 | the request count now includes one case lookup per case that names links (a sync row carries the source id and key, not the id a link is created under); no requirement weakened | implementation clarification found while planning; **flag for the owner's review** |
| 0.2.0 | 2026-11-11 | all | Approved; D-1 (narrow `unlink_automation`), D-2 (`list_automation_links` a tool, read cap 16→17, coverage and gaps via `qc_link_read`), D-3 (links per case in the ≤200 sync) decided as recommended. Consequence of D-1/D-3 noted in the plan: the write-tool cap rises 15→17 for the three new write tools (NFR-3 says exactly three are added) | owner ruling 2026-11-11 (in session), the human approval — Principle III rule 4 |

---

## Appendix A — Guidance for the `innago-functional-cases` workspace (non-normative)

Not a requirement of this server; it records what the 2026-11-11 scan of the two repositories found so
the caller maps cases correctly. The server never applies this mapping itself (T-5).

**Id facts** (counted 2026-11-11): the playwright corpus has 2,117 case ids, all `TC-<AREA>-NNNN`; its
specs tag 1,362 distinct ids as `@TC-…`. The functional-cases repository has 2,803 four-digit and 4,158
three-digit ids; 1,164 four-digit ids equal a playwright corpus id. `Source-ref:` prefixes: 1,199
`playwright:`, 1,208 `mock:`, 448 `performance:`.

**Linkable:** a case whose `Source-ref` is `playwright:<id>` **and** whose `Automation:` line says
`playwright-live: Automated`, `Automated (partial)` or `Automated (fixme)` — link `<id>` in `innago-playwright`.
**Not linkable (yet):** `mock:` and `performance:` refs, three-digit ids, and anything whose repository is not registered.

| Functional-cases `Automation:` line | `automationStatus` the caller sets | Link | Reason text |
|---|---|---|---|
| `playwright-live: Automated` | `automated` | yes | — |
| `playwright-live: Automated (partial)` | `partially_automated` | yes | what is not covered |
| `playwright-live: Automated (fixme)` | `automated` | yes | say the test is statically skipped |
| `… (stale: <id> …)` / `(expected-fail: …)` | `partially_automated` | yes | the line's own explanation |
| `Manual only`, `playwright-live: Manual only`, `Not automatable` | `manual_only` | no | required |
| `Candidate`, `Not automated`, `playwright-mock: Not automated` | `not_automated` | no | — |
| `Not yet — feature in Draft …` | `not_automated` (or `on_hold`) | no | `on_hold` needs a reason |
| blocked by a named defect or dependency in the text | `blocked` | no | required |
