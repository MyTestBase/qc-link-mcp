---
feature: "106"
slug: mcp-read-surface
version: 0.3.2
status: Approved         # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-11-11   # re-approved by the owner in session after the 0.3.2 amendment (AC-9.1: 17 read tools, 136 D-2); 2026-11-05 for 0.3.0 (16 read tools, 135 D-1)
brd_sources: [BRD-INTEG-2]
repo_role: mcp
sibling_repo: qc-link-backend
sibling_spec: ../../../qc-link-backend/specs/106-mcp-read-surface/spec.md
sibling_issue: innago-property-management/qc-link-backend#111
owner: vishal.tyagi@taazaa.com
last_updated: 2026-11-11
---

# Specification: MCP Read Surface over QC-Link

> Written for business stakeholders. **WHAT** users need and **WHY** — never HOW.
> Implementation may not begin until `status: Approved` (Constitution, Principle III).

## 1. Overview

A QA working in an AI assistant can today reach their automation code and the manual test-case
corpus that sits beside it, but not QC-Link — the system that is supposed to hold those cases.
Reaching it means leaving the assistant for a browser, which is why test cases keep being written
where the assistant can reach them instead.

This feature delivers the **read half** of the QC-Link MCP server: a locally-run server that
authenticates as one QC-Link user and lets that user's assistant retrieve and search projects,
requirements, folders, test cases, test cycles, executions and issues — seeing exactly what that
user would see in the UI, and nothing more.

It satisfies `BRD-INTEG-2` §2.1 (read), §2.3 (access is exactly the user's access), §2.5 (a
task-shaped tool surface), §2.6 (an escape hatch for uncovered capabilities) and §2.7 (unaided
setup), plus NFR-1 (credential handling) and NFR-2 (context-sized responses). Writing
(`BRD-INTEG-2` §2.2) and destructive-action safety (§2.4) are deliberately held back to a following
feature — see §2.

**Feature 106 spans all three repos.** `qc-link-backend` must teach the personal access token to
authenticate and must report an API version — §4 TD-2 and TD-4 record that neither exists today,
and without them this read surface cannot authenticate at all. `qc-link-frontend` must show the
issued token to the user, which it does not do today either, so the credential this server needs
cannot currently be obtained by anyone. Neither is optional packaging; both are prerequisites.

## 2. Non-Goals

- **Any write, update, link or delete tool.** No tool in this feature mutates QC-Link. That is
  `BRD-INTEG-2` §2.2 and §2.4, and it is the next feature. A read-only surface is what lets the
  authorization-inheritance claim (§2.3) be proven before any mutation exists to get it wrong.
- **A hosted endpoint or any network-reachable transport.** stdio only (`BRD-INTEG-2` §7.2).
  Nothing in this feature may assume the server is reachable over a network.
- **Any direct database access.** The server reads QC-Link over HTTP like any other client
  (`BRD-INTEG-2` §7.3, Constitution VI). There is no `DB_*` configuration and there must never be.
- **Generating test cases with AI.** That is `BRD-TEST-2`. This feature provides the door, not the
  author.
- **Exposing QC-Link frontend state.** Explicitly ruled out by `BRD-INTEG-2` §9.
- **Packaged distribution** (a published npm package, an auto-updater). Setup here is written
  instructions against a cloned repo; §FR-13 is bounded to that.
- **Re-implementing authorization or audit.** The server enforces nothing of its own; it surfaces
  what QC-Link decides.

## 3. User Scenarios

### Primary flow

**As a** Tester, **I want** to ask my assistant what QC-Link holds for the module I am automating
**so that** I can write and reconcile tests without leaving the editor.

1. Given a Tester has issued a personal access token from their QC-Link profile and recorded it in
   their assistant's MCP configuration, when they start the assistant, then the QC-Link tools are
   available and the server has confirmed it is talking to a compatible QC-Link.
2. Given the server is connected, when the Tester asks which test cases cover a named module, then
   the assistant returns cases drawn from QC-Link — identifier, title, priority, status and folder —
   without the Tester opening the QC-Link UI.
3. Given a project with more test cases than fit in the assistant's context, when the Tester asks
   for all of them, then the assistant receives a bounded first page together with a stated total
   and an explicit way to ask for the next page.
4. Given the Tester asks about a project they are not a member of, then the assistant reports that
   QC-Link refused access, naming the refusal — it does not return an empty list as though the
   project were empty.

### Secondary flows

**As a** Developer, **I want** to see the test cases and open defects touching the code I am
changing **so that** I can judge the blast radius of a change from the editor.

**As a** Project Owner, **I want** to ask for a project's coverage and execution state
conversationally **so that** I do not have to assemble it from report screens.

### Edge cases

- **Token revoked mid-session.** The user revokes their token from the QC-Link profile page while
  the assistant is running: every subsequent tool call reports an authentication failure naming
  re-issuing the token as the remedy. Nothing is served from a cache that outlives the credential.
- **Viewer role.** A Viewer reads everything they can see in the UI. Because this feature has no
  write tools, there is no role-dependent write refusal to test here — that case belongs to the
  write feature.
- **QC-Link unreachable.** The configured QC-Link is down or the URL is wrong: the failure is
  reported as a connection failure against the configured address, distinguishable from an empty
  result and from an authorization refusal.
- **Version skew.** The user's server is older or newer than the QC-Link it points at, in a way that
  changes a response shape: this is detected and surfaced rather than producing a silently wrong
  answer (`BRD-INTEG-2` §7.1 — with N laptops running whatever their owner last installed, skew is
  the expected state, not an exception).
- **Empty project.** A project with no test cases returns an explicit empty result the assistant can
  distinguish from a refusal or a failure.
- **Very large single entity.** One test case with a hundred steps is returned complete — pagination
  bounds collections, not individual entities.
- **Cross-tenant identifier.** A project or case id belonging to another company is refused by
  QC-Link, and the refusal is surfaced unchanged.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| TD-1 | How much of `BRD-INTEG-2` this feature carries | The read surface, plus auth, tool shaping, escape hatch and setup. Writes and destructive-action safety follow as a second feature. | The whole BRD in one feature; read+write together with distribution split out | Ships something a QA can use while the surface is small enough to prove the §2.3 inheritance claim before any mutation exists | User, 2026-09-16 |
| TD-2 | Whether the personal access token the BRD names can actually authenticate an API call | **No — it cannot today. A backend half is required.** `POST/DELETE /users/profile/token` issue and clear `users.personalAccessToken`, but **no code path anywhere verifies it**: `authenticate` accepts a JWT only (cookie or `Bearer`), and rejects anything `verifyToken` cannot decode. Accepting the token as a credential is backend work on feature 106. | Reusing the PAT as-is (it does not work); minting a JWT from the QA's password inside the server (stores a password on the laptop, expires, and defeats revocation) | `BRD-INTEG-2` §5 recorded the mechanism as *"may already exist"*. Half of it does — issuance. The verifying half does not | This spec, 2026-09-16 — supersedes the §5 assumption |
| TD-3 | Whether the MCP credential is a new token type or the existing PAT | The existing per-user PAT, taught to authenticate, rather than a second MCP-only token type | An `mcp`-scoped token class | One user-facing credential, one revocation, one page to document. Scoping buys nothing while the surface is read-only and the token already grants exactly the user's own access — revisit when writes land | This spec, 2026-09-16 (`BRD-INTEG-2` §6, engineering-owned) |
| TD-4 | How version skew is detected | A **startup handshake**: the server asks QC-Link for its API version once at launch and refuses to serve tools if it is outside the range it was built against, naming both versions. No QC-Link endpoint reports a version today (`/health`, `/ready`, `/startup` and `/metrics` return none), so **exposing one is backend work on feature 106** | Per-call version checks (cost on every call, same information); a compatibility matrix in documentation (nothing enforces it); no detection at all | Skew is the expected state under self-hosting (§7.1). Failing loudly at startup is the cheapest honest answer; a wrong response shape mid-conversation is the failure mode worth paying to avoid | This spec, 2026-09-16 (`BRD-INTEG-2` §6, engineering-owned) |
| TD-5 | Tool inventory and grouping | Task-shaped tools grouped by what a QA is doing — discovery, test authoring context, execution state, defects — held to **at most 15** in the default surface (raised to 16 by feature 135 D-1, 2026-11-05), with the escape hatch covering the long tail | One tool per endpoint (Qase shipped 83 and collapsed to ~30, `BRD-INTEG-2` §2.5); one mega-tool with a mode argument (unselectable by a model) | The lesson is available for free and should not be re-learned. A bounded count is a testable property, not a preference | This spec, 2026-09-16 (`BRD-INTEG-2` §6, engineering-owned) |
| TD-6 | What the escape hatch (§2.6) exposes | A single **read-only** passthrough that reaches any QC-Link read capability under the same credential and therefore the same authorization. It cannot issue a state-changing call | A passthrough that can reach any capability including mutations; no escape hatch | §2.6 must not become an unaudited write channel that bypasses the deliberate absence of write tools in this feature (§2) | This spec, 2026-09-16 |
| TD-7 | Whether the server caches QC-Link responses | It does not, in this feature | A short-lived response cache | A cache that outlives a revoked token breaks NFR-1's "revocation stops access immediately". Not worth the complexity before a measured need | This spec, 2026-09-16 |

**A security observation for the backend half, not a decision of this spec.** `users.personalAccessToken`
is stored as a plain `character varying` — the raw token, unhashed, recoverable by anything that can
read the row. `BRD-INTEG-1` set the opposite precedent one column away, encrypting the GitHub PAT at
rest. Turning this column into a credential that authenticates API calls (TD-2) materially raises what
it is worth. The backend half should store a hash, not the token. Flagged here because this feature is
what makes the column load-bearing; the fix belongs to the sibling spec.

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §7.2, §2.7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

The server runs locally under the user's assistant over stdio, reading its QC-Link address and the
user's personal access token from local configuration, and serves no network-reachable surface.

**Acceptance criteria**
- AC-1.1 · Launched by an MCP client over stdio with a valid address and token configured, the server
  completes the MCP handshake and advertises its tools.
- AC-1.2 · Launched with no token configured, the server reports the missing configuration by name and
  does not start serving tools.
- AC-1.3 · The server opens no listening port.

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.3 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

Every tool call is authenticated to QC-Link as the one user who owns the configured token, and the
result is exactly what QC-Link returns for that user.

**Acceptance criteria**
- AC-2.1 · A call for a project the token's owner is a member of returns that project's data.
- AC-2.2 · A call naming a project in another company is refused, and the refusal is reported as an
  authorization refusal — not as an empty result.
- AC-2.3 · After the token is revoked in QC-Link, the very next tool call fails as an authentication
  failure, with no result served from anything held in the server.
- AC-2.4 · No tool accepts a credential, user identifier or company identifier as an argument — the
  acting user is fixed by configuration and cannot be chosen per call.

### FR-3 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

An assistant can discover the projects available to the user and read a named project's details.

**Acceptance criteria**
- AC-3.1 · Asking for available projects returns each project the user may see, with its identifier,
  name, key and status.
- AC-3.2 · Asking for a project the user may not see is refused, naming the refusal.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

An assistant can read a project's requirements — listed, filtered, read individually, and related to
the test cases that cover them.

**Acceptance criteria**
- AC-4.1 · Listing a project's requirements returns identifier, title, status and priority for each.
- AC-4.2 · Reading one requirement returns its full text and the test cases linked to it.
- AC-4.3 · Asking which requirements have no covering test case returns exactly those.
- AC-4.4 · A requirement identifier from another project is refused rather than resolved.

### FR-5 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.2.0 (2026-11-02)

An assistant can read a project's test folder tree and the test cases within it, including each
case's steps.

**Acceptance criteria**
- AC-5.1 · Asking for a project's folder tree returns the folders with their parent relationships.
- AC-5.2 · Listing cases in a folder includes cases in its descendant folders, and each case carries
  identifier, title, priority, status and owner.
- AC-5.3 · Reading one test case returns its steps in order, each with its action and expected
  result, and the requirements it is linked to.
- AC-5.4 · A case that has been deleted is not returned.
- AC-5.5 · A case can be read by its key (for example `ECOM-142`) as well as by its identifier; asking
  for both, or neither, is refused at the boundary. Against a QC-Link older than API contract 2.9 the
  key form is refused by name rather than sent.
- AC-5.6 · Listing cases can leave out deprecated ones. Against a QC-Link older than API contract 2.18,
  which would ignore the filter and return them, the request is refused by name rather than sent.

### FR-6 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.2.0 (2026-11-02)

An assistant can read a project's test cycles and the execution state within them.

**Acceptance criteria**
- AC-6.1 · Listing a project's cycles returns identifier, name, status and date range for each.
- AC-6.2 · Reading a cycle returns its executions with the case each covers and the recorded result.
- AC-6.3 · Asking for a cycle's summary returns counts by result — passed, failed, skipped, not run.
- AC-6.4 · Those counts are QC-Link's own cycle totals, in which a case counts once by its effective
  status (API contract 2.8) — never a tally of execution rows, which counts a case with both a manual
  and an automated result twice. Each execution carries the effective status, whether the case's
  results disagree, and where the result came from; the summary says how many cases disagree.

### FR-7 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

An assistant can read a project's issues, including an individual issue and its links to test cases.

**Acceptance criteria**
- AC-7.1 · Listing a project's issues returns identifier, title, status, severity and assignee.
- AC-7.2 · Reading one issue returns its description and the test cases and requirements linked to it.
- AC-7.3 · Issues can be narrowed to open ones without the assistant fetching all of them first.

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

An assistant can search for test cases, requirements and issues by free text within a project,
without knowing an identifier.

**Acceptance criteria**
- AC-8.1 · A text search over a project returns matching test cases, requirements and issues, each
  labelled with what it is.
- AC-8.2 · A search matching nothing returns an explicit empty result, distinguishable from a
  refusal and from a failure.
- AC-8.3 · Search results obey the same bounding as any other collection (FR-10).

### FR-9 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.5 · **Since**: 0.1.0 · **Changed**: 0.3.0 (2026-11-05)

The tool surface is organized around QA tasks, and the number of tools loaded into an assistant's
context by default is bounded.

**Acceptance criteria**
- AC-9.1 · The default surface advertises **no more than 17 tools**, asserted by a test that fails
  when the count is exceeded.
- AC-9.2 · Every tool's description states the task it serves and when to prefer it over its
  neighbours.
- AC-9.3 · No tool's name or description refers to an HTTP method, a URL or an endpoint.

### FR-10 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 NFR-2 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

Every collection a tool returns is bounded by default and explicitly continuable.

**Acceptance criteria**
- AC-10.1 · A collection request with no size given returns a bounded default page, never the whole
  collection.
- AC-10.2 · Every bounded result states the total available and how to request the next page.
- AC-10.3 · Collection entries carry a summary shape; the full entity is returned only when one is
  read by identifier.
- AC-10.4 · Requesting a page beyond the end returns an empty page, not a failure.

### FR-11 · v1.0 · Active
**Priority**: Should · **Source**: BRD-INTEG-2 §2.6 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

A QC-Link read capability not covered by a task-shaped tool is still reachable, under the same
credential and the same authorization, without a server release.

**Acceptance criteria**
- AC-11.1 · A documented read capability with no dedicated tool is reachable through the escape
  hatch and returns the same data QC-Link would return to that user.
- AC-11.2 · A state-changing request through the escape hatch is refused by the server itself,
  before reaching QC-Link.
- AC-11.3 · An escape-hatch call that QC-Link refuses surfaces that refusal unchanged.

### FR-12 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §7.1 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

At startup the server establishes whether the QC-Link it points at is one it can serve, and refuses
to serve tools when it is not.

**Acceptance criteria**
- AC-12.1 · Against a compatible QC-Link, startup completes and tools are advertised.
- AC-12.2 · Against an incompatible QC-Link, the server reports both versions and the action to take,
  and advertises no tools.
- AC-12.3 · Against a QC-Link that reports no version at all, the server reports that it cannot
  establish compatibility and names upgrading QC-Link as the remedy.
- AC-12.4 · Against an unreachable address, the failure names the configured address and is
  distinguishable from an authentication failure.

### FR-13 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-2 §2.7 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

A QA who has never used MCP can connect their assistant to QC-Link unaided, following written
instructions, using a credential they issue themselves.

**Acceptance criteria**
- AC-13.1 · The instructions cover, end to end: issuing the token in QC-Link, configuring the server,
  starting the assistant, and one query that proves it works.
- AC-13.2 · No step requires an administrator, a deployment change, or a database credential.
- AC-13.3 · The instructions name how to revoke the token and what happens when it is revoked.
- AC-13.4 · A QA following them unaided is issuing queries against their own projects within fifteen
  minutes (SC-1).

### FR-14 · v1.0 · Active
**Priority**: Must · **Source**: §2 Non-Goals · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-09-16)

No tool in this feature changes anything in QC-Link.

**Acceptance criteria**
- AC-14.1 · A test enumerates every advertised tool and fails if any of them can issue a
  state-changing request to QC-Link.
- AC-14.2 · The escape hatch is covered by that enumeration (AC-11.2).

## 6. Non-Functional Requirements

### NFR-1: The credential is the user's, revocable by the user, and never shared
- **Category**: Security
- **Source**: BRD-INTEG-2 NFR-1
- **Requirement**: The server is configured with one personal access token scoped to one QC-Link
  user, held only in local configuration that is never committed, never written to logs or error
  output, and never embedded in shared configuration. Revocation takes effect on the next call.
- **Verification**: Revoking the token halts that user's access at the next tool call and affects no
  other user. A scan of the server's log and error output across a full session finds no occurrence
  of the token value.

### NFR-2: Responses fit a model's context
- **Category**: Usability / Cost
- **Source**: BRD-INTEG-2 NFR-2
- **Requirement**: No tool response exceeds **25,000 characters**, measured against the largest
  project available, with continuation available for anything truncated by that bound.
- **Verification**: Every read tool is exercised against the largest project QC-Link holds and each
  response is measured under the bound, with the continuation path exercised for those that page.

### NFR-3: Startup is fast enough not to be noticed
- **Category**: Performance
- **Source**: BRD-INTEG-2 §2.7
- **Requirement**: From launch to tools advertised, including the FR-12 handshake, under **2 seconds**
  against a QC-Link on the local network.
- **Verification**: Measured over ten launches against a running QC-Link; the slowest is under the
  bound.

## 7. Success Criteria

- **SC-1**: A QA who has never used MCP is issuing queries against their own QC-Link projects within
  **fifteen minutes** of opening the instructions, unaided.
- **SC-2**: A QA can answer "what test cases cover this module, and which of them failed in the last
  cycle" entirely from the assistant, without opening the QC-Link UI.
- **SC-3**: For each of the three most common read tasks — find the cases covering a module, check a
  cycle's results, look up an open defect — an assistant selects the right tool without being told
  which to use, in **9 of 10 attempts** across differently-phrased requests.
- **SC-4**: A query against the largest project returns a usable answer rather than exhausting the
  assistant's context, every time.
- **SC-5**: Access a user does not have in the QC-Link UI is not obtainable through the assistant,
  and an attempt is reported as a refusal rather than as absence.

## 8. API Surface

**This server exposes no HTTP surface** (FR-1, AC-1.3). What follows is the QC-Link API this feature
consumes. Per-tool contracts belong in [`contracts/`](./contracts/) and are written during
`/speckit.plan`.

Errors surfaced to the assistant are distinguishable in four classes, never collapsed into one:
**not configured** (FR-1), **not authenticated / token revoked** (FR-2), **refused by QC-Link**
(FR-2, and never rendered as an empty result), and **QC-Link unreachable or incompatible** (FR-12).

Every refusal a tool returns — not authenticated, refused, not found, conflict, redirected, rate
limited, server error, unreachable, unreadable response, or a question this QC-Link cannot answer
(`unsupported`) — reaches the MCP client as an **error result** (`isError: true`), with its
explanation as the result's text. The flag is what an MCP client acts on without reading the prose;
the text is what a model reads. Data, including a genuinely empty collection, never carries the flag.

## 9. QC-Link API surface consumed

`qc-link-mcp` owns no data and touches no database (Constitution VI). This feature reads:

| Capability | QC-Link endpoint | Requirement | On refusal |
|---|---|---|---|
| Projects the user may see | `GET /projects` | FR-3 | surfaced as a refusal |
| One project | `GET /projects/:id` | FR-3 | surfaced as a refusal |
| Requirements, filtered | `GET /:projectId/requirements` — reads `folderId`/`page`/`limit`, and **`search` since API contract 1.1** (backend#496, PR #504, merged 2026-10-19: `ILIKE` on title/description, ≤ 100 chars, applied before paging). A QC-Link on contract 1.0 ignores `search` | FR-4, FR-8 | surfaced as a refusal |
| One requirement | `GET /:projectId/requirements/:requirementId` | FR-4 | surfaced as a refusal |
| Requirements with no coverage | `GET /:projectId/requirements/orphans` | FR-4 | surfaced as a refusal |
| Requirement ↔ case traceability | `GET /:projectId/requirements/traceability-matrix` | FR-4 | surfaced as a refusal |
| Test folder tree | `GET /projects/:projectId/test-folders` | FR-5 | surfaced as a refusal |
| Test cases, filtered and searched | `GET /projects/:projectId/test-cases` — also **`hideDeprecated` since API contract 2.18** (an older QC-Link ignores it) | FR-5, FR-8, FR-10 | surfaced as a refusal |
| One test case with steps | `GET /projects/:projectId/test-cases/:id`, or **`/test-cases/by-key/:key` since API contract 2.9** | FR-5 | surfaced as a refusal |
| Test cycles and executions | `GET` under `/test-cycles` — the cycle row carries `passedCount`, `failedCount`, `skippedCount`, `notExecutedCount` and (since 2.8) `disagreeingCount`, counted once per case; each execution carries `effectiveStatus`, `disagreeing` and `origin` | FR-6 | surfaced as a refusal |
| Issues, filtered | `GET /issues` — filters by one `statusId`, and **`statusCategory` since API contract 1.2** (backend#495, PR #506, merged 2026-10-19: comma-separated `new,in_progress,closed`, applied before paging). A QC-Link on contract ≤ 1.1 ignores `statusCategory` | FR-7 | surfaced as a refusal |
| API version | `GET /api/version` — built by the backend half; reports **`1.4`** on backend `main` as of 2026-10-22 (1.1 requirement `search`, 1.2 issue `statusCategory`, 1.3 requirement attachments #507, 1.4 `requirementNumber` #305). **2.0** is approved and in flight (backend #286, branch `chore/286-api-contract-2-0`): no `value` on `VALIDATION_ERROR` entries (#555 / PR #558), Viewer automation trigger → 403 (#518 / PR #524), refused install callback → 302 (#533), inactive sign-in → 401 (#517 / PR #522). None is read by this read surface, so the server accepts **1.x and 2.x** (`SUPPORTED_MAJORS`) and refuses any other major | FR-12 | see TD-4 |
| Authenticating with a PAT | built by the backend half; the profile reports `personalAccessTokenIssuedAt` since backend #503 (#500) | FR-2 | see TD-2 |

The list-and-filter capability FR-10 depends on is already present in QC-Link: its test-case listing
accepts `page`, `limit`, `search` and per-field filters and returns a total. FR-10 is therefore a
matter of choosing defaults and shaping results, not of new backend capability.

The last two rows are the whole reason for the paired backend feature.

**Filters newer than contract 1.0 are used only against a QC-Link that reports them.** A same-major
older QC-Link is compatible (FR-12) but silently ignores a filter parameter it predates, so a tool
that sent one would present an unfiltered list as the answer. Adoption of the 1.1 / 1.2 filters is
in [qc-link-mcp#12](https://github.com/innago-property-management/qc-link-mcp/pull/12) (open as of
2026-10-20): each filter is gated on the contract minor reported at the handshake, and below it the
tool keeps the explicit "this QC-Link cannot …" refusal.

**Candidate, not in scope**: backend #529 / #532 (feature 112, merged 2026-10-20) added reads of
automation batches and their run status, plus a rerun-failed action. A read tool for automation run
status would fit `get_test_cycle`'s neighbourhood under FR-6; the rerun is a write and belongs to the
`BRD-INTEG-2.2` surface. Neither is built here; a new tool needs a spec change against FR-9's cap.

## 10. Security & Tenancy

- **This server enforces nothing, and that is the design** (`BRD-INTEG-2` §7.3, Constitution VI).
  Every `UserRole`, `CompanyRole` and project-membership rule is applied by QC-Link's API, which also
  writes the audit entries. The server's only obligations are to authenticate as exactly one user
  (FR-2) and to surface a refusal as a refusal rather than mask it as absence (AC-2.2, AC-11.3).
- **No company scoping is implemented here.** `companyId` filtering happens inside QC-Link. No tool
  accepts a company or user identifier as an argument (AC-2.4), so there is no path by which a call
  can be made to act as someone else.
- **The credential is per-user and local** (NFR-1). There is no `DB_*` configuration and there must
  never be one — no database credential reaches a developer machine (`BRD-INTEG-2` §7.3).
- **CSRF does not apply**: stdio transport, no browser, and no state-changing call in this feature
  (FR-14).
- **Audit**: reads through the assistant are subject to whatever QC-Link already records for reads.
  This feature adds no audit capability and removes none. Distinguishing an assistant-originated
  action from a UI action in the audit trail (`BRD-INTEG-2` §2.3) becomes testable when writes land;
  the sibling backend spec should carry the request-source marking so it is in place beforehand.
- **Token storage at rest** is the sibling spec's concern — see the observation at the end of §4.

## 11. Traceability Matrix

Reconciled against the code on `main` (spec 0.1.3, 2026-10-20). Tasks are from [tasks.md](./tasks.md); test
files are the ones that actually exist and name the requirement in a test title (hard rule 13).
"Live only" means the requirement is evidenced by the gate-8 walk through a real MCP client
(`manual_tests_bdd.md`, T4.1/T4.2) and by no automated test.

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T2.2, T4.1 | `src/config.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live |
| FR-2 | T1.2, T1.3, T4.1, T4.2 | `src/client/errors.test.ts`, `src/client/QcLinkClient.test.ts`, `src/server.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live |
| FR-3 | T3.3 | `tests/integration/readSurface.test.ts` | integration, live |
| FR-4 | T3.4 | `src/tools/requirements.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live — text search: backend#496 **landed** (contract 1.1); MCP adoption in qc-link-mcp#12 (open) |
| FR-5 | T3.5, T6.1, T6.2 | `src/tools/testCases.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live |
| FR-6 | T3.6, T6.3 | `src/tools/testCycles.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live |
| FR-7 | T3.7 | `src/tools/issues.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live — AC-7.3: backend#495 **landed** (contract 1.2); MCP adoption in qc-link-mcp#12 (open) |
| FR-8 | T3.8 | `src/tools/search.test.ts`, `src/mappers/entities.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration, live — requirements leg of AC-8.1: backend#496 **landed** (contract 1.1); MCP adoption in qc-link-mcp#12 (open) |
| FR-9 | T3.1 | `src/tools/registry.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration |
| FR-10 | T3.2 | `src/mappers/entities.test.ts` (exercises `paging.ts`), `src/tools/{requirements,testCases,testCycles,issues}.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration |
| FR-11 | T3.9 | `src/client/QcLinkClient.test.ts`, `src/tools/registry.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration |
| FR-12 | T2.1, T5.3 | `src/client/version.test.ts`, `tests/integration/versionHandshake.test.ts` | unit, integration, live |
| FR-13 | T4.1, T5.1, T5.2 | none automated — live walk-through | live |
| FR-14 | T3.1 | `src/tools/registry.test.ts` | unit |
| NFR-1 | T1.1, T1.3 | `src/config.test.ts`, `src/client/QcLinkClient.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration |
| NFR-2 | T3.2, T3.V | `src/mappers/entities.test.ts`, `tests/integration/readSurface.test.ts` | unit, integration |
| NFR-3 | T2.V | none automated — measured by hand over ten launches | live |

## 12. Assumptions & Dependencies

- **Assumption**: QC-Link's existing read endpoints return everything the listed tools need without
  new query capability. Verified for test cases (page/limit/search/filters with a total); assumed
  and to be confirmed during `/speckit.plan` for cycles, executions and issues. If wrong for one of
  those, that endpoint's paging becomes additional backend-half scope.
- **Assumption**: the QAs who will use this already run an MCP-capable assistant on a machine that
  can reach a QC-Link instance. If they cannot, SC-1's fifteen minutes is not achievable and the
  distribution story (`BRD-INTEG-2` §7.1) needs revisiting before this ships.
- **Assumption**: a tester's project membership rarely changes mid-session, so TD-7's decision not to
  cache costs little.
- **Depends on**: `qc-link-backend` feature 106 — PAT authentication (TD-2) and a version endpoint
  (TD-4). **This feature cannot pass its integration gate without both.** The backend half must
  merge first.
- **Depends on**: `qc-link-frontend` feature 106 — the Profile page shows the issued token to the
  user. Today it does not: the issuing response is discarded and the display panel reads a field the
  profile response has never carried, so the value reaches nobody. Not a code dependency, but FR-13
  and SC-1 are unreachable until it lands, because there is no way for a QA to obtain the credential
  the instructions tell them to configure.
- **Depends on**: a running QC-Link for gates 4 and 8 — integration tests drive tools against a real
  instance, never a mocked client (Constitution, gate 4).
- **Blocks**: the write feature (`BRD-INTEG-2` §2.2, §2.4), which builds on this feature's client,
  mapper and tool-registry layers.
- **Blocks**: `BRD-AUTOMATION-2`, whose coverage reconciliation is this server's first consumer.

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-09-16 | — | initial draft | First feature under `BRD-INTEG-2`, approved 2026-09-16 |
| 0.1.1 | 2026-10-14 | — | §11 Traceability Matrix filled from the code on `main` — tasks and the test files that actually exist | The matrix still held the pre-plan `TBD` rows and test paths (`src/tools/projects/*.test.ts`, `src/client/version.test.ts`, …) that were never created. No requirement text changed. |
| 0.1.2 | 2026-10-14 | FR-4, FR-5, FR-6, FR-7, FR-8, FR-10, FR-12 | §11: unit and integration tests now exist for FR-4–FR-8 and FR-12 and are named. §9: the issue and requirement rows record what QC-Link's endpoints actually filter on. AC-7.3 and the requirements leg of AC-8.1 recorded as blocked on backend#495 / #496 | qc-link-mcp#10. Writing the tests against the real controller shapes found nine defects — page totals read from the page, issue status an object, folder parents and typed steps read from the wrong fields, three unpaged lists re-sent whole on every page, `openOnly` and requirement `search` silently ignored by QC-Link — and three smaller field gaps (requirement owner, execution time, an issue's requirement links rendered as "none"). Fixed here where the MCP could; the two that need QC-Link to filter are now reported to the model instead of answered wrongly. No requirement text changed. |
| 0.1.3 | 2026-10-20 | FR-4, FR-7, FR-8, FR-12 | Reconciliation, no requirement text changed. §9: the requirement and issue rows record the filters QC-Link now has — `search` (backend#496, PR #504, contract 1.1) and `statusCategory` (backend#495, PR #506, contract 1.2); the version row records backend `main` at contract **1.3**; the PAT row notes `personalAccessTokenIssuedAt` (#503). §9 adds the version-gating rule for post-1.0 filters and a not-in-scope candidate (automation run status, backend #529/#532). §11: the AC-7.3 / AC-8.1 / FR-4 search blockers are recorded as landed at the backend, with MCP adoption in qc-link-mcp#12 | Backend changes since qc-link-mcp#11; owner asked for all specs and docs brought to current status |
| 0.1.4 | 2026-10-22 | FR-2, FR-12 | No requirement text changed — FR-12 already speaks of "the range it was built against" (TD-4). The range is now **contract 1.x and 2.x**, not 1.x alone; FC-MCP-8's decided edge moves from "2.0 refused" to "3.0 refused". §9's version row records backend `main` at 1.4 and the four 2.0 breaking changes, each audited against every tool and found unread. The client no longer follows redirects: a 3xx is classified `redirected` rather than followed with the bearer token, because since 2.0 a refused install callback — reachable through `qc_link_read` — answers 302 (#533) | Owner approved QC-Link's bump to API contract 2.0 (backend #286); without this, every installed copy would refuse to start against a 2.0 QC-Link |
| 0.1.5 | 2026-10-22 | FR-2 | Clarification, no requirement text changed. §8 states that every refusal kind reaches the MCP client as an error result (`isError: true`) with its explanation kept, and that data never carries the flag; §11 adds `src/server.test.ts` to FR-2. The code had returned refusals as ordinary text results — a defect against AC-2.2 and hard rule 5, fixed here, not a change in intended behaviour | qc-link-mcp#17: an MCP client branching on `isError` read a refusal as a successful call |
| 0.2.0 | 2026-11-02 | FR-5 | AC-5.5 (case by key, contract 2.9) and AC-5.6 (`hideDeprecated`, contract 2.18) added; §9 rows updated | qc-link-mcp#32. Audit against contract 2.21 found `get_test_cycle` tallying raw execution rows — a case with a manual and an automated result counted twice, so the MCP disagreed with the QC-Link UI — and the README promising key lookup the tool did not have. Owner instruction 2026-11-02 (in session): "fix all gaps" |
| 0.2.0 | 2026-11-02 | FR-6 | AC-6.4 added (cycle totals are QC-Link's own, a case counts once, contract 2.8); AC-6.3's "blocked" corrected to "skipped", QC-Link's own word | qc-link-mcp#32. Audit against contract 2.21 found `get_test_cycle` tallying raw execution rows — a case with a manual and an automated result counted twice, so the MCP disagreed with the QC-Link UI — and the README promising key lookup the tool did not have. Owner instruction 2026-11-02 (in session): "fix all gaps" |
| 0.3.0 | 2026-11-05 | FR-9 | AC-9.1: the default read surface may advertise at most **16** tools (was 15), for the one new `get_shared_steps` tool | Feature 135 (`135-shared-steps-sync-gaps`) decision D-1, owner-approved 2026-11-05: without one named tool, the shared step library is undiscoverable. Behaviour change, so status returns to Review for the owner to re-confirm Approved |
| 0.3.1 | 2026-11-05 | — | status Approved (re-approval of 0.3.0) | Owner approval in session 2026-11-05; no behaviour change |
| 0.3.2 | 2026-11-11 | FR-9 | AC-9.1: the default read surface may advertise at most **17** tools (was 16), for the one new `list_automation_links` tool; coverage and gaps are read through `qc_link_read` | Feature 136 (`136-mcp-automation-links`) decision D-2, owner-approved in session 2026-11-11 (the human re-approval, Principle III rule 4); status stays Approved on that ruling |
