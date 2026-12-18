---
feature: "151"
slug: mcp-cycle-report-share
version: 0.1.4
status: Approved            # Draft → Review → Approved → Implemented → Deprecated
brd_sources: [BRD-INTEG-2, BRD-REPORT-1]
repo_role: mcp
sibling_repo: qc-link-backend   # backend 151-public-cycle-report (contract 2.51) owns the routes; the frontend owns the public page
sibling_spec: ../../../qc-link-backend/specs/151-public-cycle-report/spec.md
sibling_issue: innago-property-management/qc-link-backend#771   # this half's own issue is innago-property-management/qc-link-mcp#87
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-12-18   # scope (create and list only, no revoke, no opt-in switch) approved in session
owner: vishal.tyagi@taazaa.com
last_updated: 2026-12-18
---

# Specification: Public cycle-report share links in the MCP

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW.
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

QC-Link can share a read-only snapshot of a test cycle's results through a public link, so a
stakeholder who has no QC-Link account can see how a round of testing went. A Tester creates that link
in the web app. Today a user who asks the assistant for "a shareable link to this cycle's results"
gets no answer, because the MCP cannot create one.

This feature lets the assistant create such a link and give the user the full address, and list the
links a cycle already has. It extends `BRD-INTEG-2` §2.2 (write) and uses the routes of backend
feature 151 (`BRD-REPORT-1`).

## 2. Non-Goals

- **No revoking of a link.** Revoking is a delete; this server has exactly two deletes
  (`delete_shared_step`, `unlink_automation`) and a third needs its own owner decision and a
  `BRD-INTEG-2` amendment. A link is revoked in the QC-Link web app.
- **No company opt-in switch.** Turning public reports on or off is a Company Admin setting; the
  assistant explains it when creation is refused but never changes it.
- **No reading of the public report itself.** Whoever holds the link reads it in a browser.
- **No new access.** The same QC-Link role (Tester or higher on the project) is needed as in the web
  app, and a read token is not offered the create tool (the list tool is offered to it, but QC-Link still needs the Tester role to answer it).

## 3. User Scenarios

### Primary flow
**As a** Tester, **I want** to ask the assistant for a public link to a cycle's results **so that** I
can send it to a stakeholder without opening the web app.

1. Given a completed cycle, when I ask "give me a shareable link for this cycle", then the assistant
   creates the link and shows me the full address, how long it works, and what it hides.
2. Given I also want failure messages shown, when I ask for them, then the link includes them and the
   answer says so.
3. Given I ask which links a cycle already has, then I see each link's state, expiry and view count,
   and never an address (QC-Link does not keep it).

### Edge cases
- The company has not turned public reports on: refused, saying a Company Admin must turn it on in
  QC-Link settings; nothing is created.
- The cycle already has 20 active links, or I made 10 links this hour: refused with QC-Link's reason.
- QC-Link is older than the feature: refused, naming the contract level that has it; nothing is sent.
- The address of the QC-Link web app cannot be learned: the answer still gives the secret part and says
  to put it after `<QC-Link web address>/shared/cycle-report#`.
- A read token, or a project role below Tester: refused by name, nothing sent.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| 1 | Tools | `create_cycle_report_share` (write) and `list_cycle_report_shares` (read) | One tool with a mode; a revoke tool | A read must stay available to a read token; revoke needs a third delete exception | owner 2026-12-18 |
| 2 | Where the web address comes from | The `webUrl` QC-Link advertises, learned at startup and used only to print the link; a local address is ignored when QC-Link is not local | A new required setting | Nothing for the user to configure; it never becomes a request destination (124 TD-2) | assumed — flag for review |
| 3 | Visibility defaults | Everything hidden (failure messages, notes, people, build details); each is shown only when the user asks | Show by default | The link is readable by anyone who holds it; least disclosure | backend 151 FR-2 |
| 4 | The secret | Returned once in the answer, never logged, never stored by this server; the answer reminds that anyone holding the link can read the snapshot | Store for later listing | QC-Link keeps only a hash and so cannot show it again | backend 151 AC-2.5 |
| 5 | Repeat calls | Never retried or de-duplicated; each call makes a new link | De-duplicate by cycle | A repeat is a deliberate act; QC-Link caps links per cycle and per hour | assumed — flag for review |
| 6 | Contract gate | Both tools refused locally below 2.51 | Send and let it fail | Same rule as every contract-gated input | 134/135 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2, BRD-REPORT-1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-18)

A Tester can ask for a public link to a cycle and receives the full address, once.

**Acceptance criteria**
- AC-1.1 · Given a read-write token, a cycle and QC-Link at contract 2.51 or newer, when the tool is called with only the project and cycle, then a link is created that expires in 30 days and hides failure messages, notes, people and build details, and the answer gives the full address, the expiry date and the four visibility choices.
- AC-1.2 · Given `expiresInDays` of 1 to 90 and any of the four visibility choices set, then they are sent as given and the answer echoes what QC-Link recorded.
- AC-1.3 · Given `expiresInDays` outside 1 to 90 or not a whole number, then the call is refused before anything is sent.
- AC-1.4 · Given the QC-Link web address is known, then the address is `<web address>/shared/cycle-report#<token>`; given it is not, then the answer gives the token only and says how to build the address.
- AC-1.5 · The answer says that anyone holding the link can read the snapshot until it expires, and that the address is shown only now.
- AC-1.6 · Given the same call made twice, then two links are created (no de-duplication) and each answer is its own.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-18)

Every refusal QC-Link gives is passed on in words a user can act on, and nothing is hidden or retried.

**Acceptance criteria**
- AC-2.1 · Given the company has not turned public reports on (QC-Link's `PUBLIC_REPORTS_DISABLED`), then the refusal says a Company Admin must turn it on in QC-Link settings and that nothing was created.
- AC-2.2 · Given 20 active links already (`SHARE_LIMIT_REACHED`) or the hourly limit (429), then the refusal says so and nothing is retried.
- AC-2.3 · Given QC-Link below contract 2.51, then the call is refused locally, naming 2.51, and nothing is sent.
- AC-2.4 · Given a read token, then the tool is not offered; given a project role below Tester, QC-Link's 403 is shown by name.
- AC-2.5 · Given an unknown project or cycle, then QC-Link's not-found is shown.
- AC-2.6 · Given a create whose outcome is unknown (QC-Link answered 5xx, could not be reached, or answered something unreadable), then the refusal says a public link may have been created and to check with the list tool before asking again; a create is never repeated by this server.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-REPORT-1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-12-18)

A user can list a cycle's links with their state, without ever seeing an address.

**Acceptance criteria**
- AC-3.1 · Given a cycle with links, then the answer lists each with id, state (active, expired or revoked), who made it, created and expiry dates, what it shows, view count, last viewed, and the last four characters of the token.
- AC-3.2 · Given QC-Link reports that sharing is off for the company, then the answer says so and still lists the existing links.
- AC-3.3 · No answer of either tool contains a token other than the one just created, and nothing contains a stored hash or the snapshot.
- AC-3.4 · Given QC-Link below contract 2.51, then the call is refused locally, naming 2.51.
- AC-3.5 · This tool is offered to a read token as well as a read-write one. Being offered it is not being allowed to use it: QC-Link answers a project role below Tester with 403, shown by name.

## 6. Non-Functional Requirements

### NFR-1: The secret is never kept
**Source**: [DERIVED] backend 151 AC-2.5 (QC-Link keeps only a hash, so the token cannot be shown again)

The token appears only in the answer to the call that created it and in no log line, error text or
later answer. **Verification**: unit tests assert the token is absent from every refusal and every
list answer; the server writes no tool argument or result to its log.

### NFR-2: One request per call
**Source**: [DERIVED] hard rule 6 (a write is sent once, never retried)

A create is one request and a list is one request; neither is retried. **Verification**: unit tests count requests.

## 7. Success Criteria

- **SC-1**: A Tester gets a working public link to a cycle by asking the assistant once.
- **SC-2**: No answer other than the create call's ever contains a link's secret.
- **SC-3**: Nothing is deleted and no company setting is changed.

## 8. API Surface

| Method | Path | Auth | Role | Requirement |
|---|---|---|---|---|
| POST | `/projects/:projectId/test-cycles/:cycleId/report-shares` | required | Tester | FR-1, FR-2 |
| GET | `/projects/:projectId/test-cycles/:cycleId/report-shares` | required | Tester | FR-3 |

Error cases: 400 bad body; 403 role or `PUBLIC_REPORTS_DISABLED`; 404 unknown cycle; 409 `SHARE_LIMIT_REACHED`; 429 hourly limit.

## 9. QC-Link API surface consumed

Only the two routes above, over HTTP, as the token's user, plus the unauthenticated well-known
description read at startup (for the web address). Both routes are new in API contract 2.51.

## 10. Security & Tenancy

- This server enforces nothing: QC-Link requires the Tester role and the company opt-in. A refusal is shown, not hidden.
- The web address read from the well-known document is used only to print the link, never as a request destination.
- The secret is returned once and kept nowhere; defaults reveal nothing beyond pass/fail counts and case titles as backend 151 defines.
- No delete; the write client's delete allow-list is unchanged. The company opt-in setting is not reachable from this server.

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1, T1.2 | `src/tools/cycleReportShares.test.ts`; FC-SHARE-1 to FC-SHARE-12, FC-SHARE-35, FC-SHARE-40 | unit, integration, live |
| FR-2 | T1.1 | `src/tools/cycleReportShares.test.ts`; FC-SHARE-13 to FC-SHARE-24, FC-SHARE-36, FC-SHARE-38, FC-SHARE-39, FC-SHARE-42 | unit, live |
| FR-3 | T1.3 | `src/tools/cycleReportShares.test.ts`; FC-SHARE-19, FC-SHARE-25 to FC-SHARE-31, FC-SHARE-35, FC-SHARE-41 | unit, integration, live |
| NFR-1 | T1.1, T1.3 | same; FC-SHARE-12, FC-SHARE-29, FC-SHARE-32, FC-SHARE-33, FC-SHARE-37 | unit |
| NFR-2 | T1.1, T1.3 | same; FC-SHARE-11, FC-SHARE-16, FC-SHARE-34, FC-SHARE-38 | unit |

## 12. Assumptions & Dependencies

- **Depends on**: backend 151 at API contract 2.51 (merged, on dev, gate 9a closed).
- **Assumption**: QC-Link's well-known document carries `webUrl` (it does in backend `wellKnown.controller.ts`).
- **Assumption**: tool counts follow the registry caps, raised in the plan by one read and one write tool.
- **Mirror**: the same change is ported to the MyTestBase fork after merge here.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-12-18 | — | initial draft; status Approved with the owner's scope (create and list only) | owner asked for the assistant to create the public link and approved the scope in session |
| 0.1.1 | 2026-12-18 | FR-3, §2 | non-goal reworded (read token not offered create; list offered); AC-3.5 says offered is not allowed; sibling links fixed; NFR-1 verification narrowed to what is tested | sdet-reviewer findings M1, B1 |
| 0.1.2 | 2026-12-18 | — | functional case suite added (`specs/functional/cycle-report-share/`) and traced in section 11 | owner asked for functional cases after the feature merged |
| 0.1.3 | 2026-12-18 | FR-2 | AC-2.6 added: an unknown create outcome says a link may exist | sdet-reviewer M5 on the functional suite: a 5xx or dropped connection on a non-idempotent create risks a duplicate public link |
| 0.1.4 | 2026-12-18 | §11 | `integration` restored to the FR-1 and FR-3 rows: the gate is open (no integration suite exists), not dropped; AC-2.6 refusal wording now replaces QC-Link's 5xx "try again later" text; the connection and unreadable-answer messages are kept, with the advice appended | sdet-reviewer on release 0.4.0 (minor 1 and 3) |
