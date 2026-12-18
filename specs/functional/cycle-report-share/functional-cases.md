---
module: cycle-report-share
feature: "151"
slug: mcp-cycle-report-share
brd_sources: [BRD-INTEG-2, BRD-REPORT-1]
version: 1.0.0
status: Draft                        # Draft → Review → Approved → Maintained → Deprecated
last_updated: 2026-12-18
owner: vishal.tyagi@taazaa.com
coverage_target: 100%
automation_status: 29 of 42 automated (69%); 10 AUTOMATABLE, 1 SEMI, 2 MANUAL (automated + automatable = 93%; below the 90-95% benchmark for automated alone)
---

# Functional Test Cases: Public cycle-report share links

**Spec**: [../../151-mcp-cycle-report-share/spec.md](../../151-mcp-cycle-report-share/spec.md) ·
**BDD journeys**: [../../151-mcp-cycle-report-share/manual_tests_bdd.md](../../151-mcp-cycle-report-share/manual_tests_bdd.md) ·
**Live walk**: [../../151-mcp-cycle-report-share/live-walk-2026-12-18.md](../../151-mcp-cycle-report-share/live-walk-2026-12-18.md)

Black-box cases for `create_cycle_report_share` and `list_cycle_report_shares` (feature 151, needing QC-Link contract 2.51).
Technique codes: `EP` equivalence partition, `BVA` boundary value, `DT` decision table, `STT` state transition, `EG` error guessing, `UC` use-case journey.

The tool-surface rule (Constitution Principle X): these cases prove this server neither widens nor hides what QC-Link answers and never keeps a link's secret.
The rules QC-Link itself enforces (who may create, the 20-link cap, the 10-an-hour limit, what a link shows, revoking) are proved by backend 151's cases in
`../../../../qc-link-backend/specs/functional/`; the public page is proved by the frontend's. Cases marked *walked live* were run once through a real MCP client on 2026-12-18 (`live-walk.mjs`); that walk is evidence, not a repeatable suite.

| ID | Technique | Action | Expected | Covers | Marker |
|---|---|---|---|---|---|
| FC-SHARE-1 | `EP` | Create a link with only the project and cycle (read-write token, contract 2.51, company opted in) | One request with an empty body; the answer gives the full link, a 30-day expiry and says everything extra is hidden | `AC-1.1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (the `include` echo is asserted in FC-SHARE-2, not here) · walked live (D1–D3) |
| FC-SHARE-2 | `EP` | Create with `expiresInDays: 7` and `include: {failureMessages, notes}` | Both sent exactly as given; the answer echoes what QC-Link recorded (7 days, those two shown, people and build details hidden) | `AC-1.2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (E1) |
| FC-SHARE-3 | `BVA` | `expiresInDays` of 0, 1, 2, 89, 90, 91 | 0 and 91 refused at the boundary, nothing sent; 1, 2, 89 and 90 accepted | `AC-1.2, AC-1.3` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (covers 0, 1, 30, 90, 91; 2 and 89 still to add) · walked live (F) |
| FC-SHARE-4 | `EG` | `expiresInDays` of 1.5, -1, `"30"`, `null` | Each refused at the boundary naming the argument; nothing sent, no link created | `AC-1.3` | `[AUTOMATABLE]` gate 4 (1.5 and -1 are covered by the schema unit test; the string and `null` are not; `NaN` cannot cross JSON-RPC) |
| FC-SHARE-5 | `EP` | Set each of `failureMessages`, `notes`, `people`, `buildDetails` alone | Only that key is sent; the answer shows only that one revealed | `AC-1.2` | `[AUTOMATABLE]` gate 4 (only `failureMessages` and, in FC-SHARE-2, `notes` are sent by a create test today; `people` and `buildDetails` are not) |
| FC-SHARE-6 | `EG` | `include` with an unknown key (`secrets`) or a non-boolean (`"true"`, `1`) | Refused at the boundary; nothing sent | `AC-1.2, AC-1.3` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (unknown key); non-boolean value not yet tested |
| FC-SHARE-7 | `EP` | Create when the web address of QC-Link is known | `link` is `<web address>/shared/cycle-report#<43 characters>`, one line, nothing added or removed | `AC-1.4` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (D1) |
| FC-SHARE-8 | `EP` | Create when QC-Link did not advertise a web address | No `link`; `linkSecret` and a sentence saying how to build the address | `AC-1.4` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |
| FC-SHARE-9 | `DT` | Advertised web address is local / not local × the API reached is local / not local | Local web address with a non-local API is dropped (so no link a recipient cannot open); every other combination is kept | `AC-1.4` | `[AUTO]` `src/client/discovery.test.ts` (all four cells) |
| FC-SHARE-10 | `EP` | Read the answer of a successful create | States that anyone holding the link can read the snapshot until it expires, and that the address is shown only now | `AC-1.5` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (D3) |
| FC-SHARE-11 | `EP` | Make the same call twice | Two requests, two links, two different secrets; no de-duplication and no retry | `AC-1.6, NFR-2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (two different secrets asserted) · walked live (J1 counts the links, not that the secrets differ) |
| FC-SHARE-12 | `EG` | QC-Link answers 201 with no `token`, or a token that is not 43 characters of `A-Z a-z 0-9 _ -` | Refused as an unexpected answer; says a link may exist and to check with the list tool before trying again; the odd token is not echoed | `AC-1.1, NFR-1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (missing token); wrong-length token not yet tested |
| FC-SHARE-13 | `DT` | Company opt-in (off / on) × the caller's project role (Viewer / Developer, which normalises to Tester / Tester / Project Admin / Company Admin / Super Admin / no role on the project) | Off: refused for everyone, in words. On: Viewer refused (403); Tester, Project Admin and Company Admin get a link; no role on the project is QC-Link's 404 | `AC-2.1, AC-2.4` | `[AUTOMATABLE]` gate 4 · walked live once with Company Admin (super admin), Tester and Viewer (`live-walk.mjs`); Developer, Project Admin and no-role not walked; no repeatable integration suite |
| FC-SHARE-14 | `EP` | QC-Link answers 403 `PUBLIC_REPORTS_DISABLED` | Says public reports are off for the company, that a Company Admin must turn them on in QC-Link settings, that this server cannot, and that no link was created | `AC-2.1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (B2) |
| FC-SHARE-15 | `EP` | QC-Link answers 409 `SHARE_LIMIT_REACHED` (20 active links) | Says the cycle has the most links allowed (20), none was created, and to revoke one in the web app or wait; through the real write client, not only the classifier | `AC-2.2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (wording says no link was created; the 'revoke one or wait' advice is not asserted) · not seen live: the hourly limit trips first |
| FC-SHARE-16 | `EP` | QC-Link answers 429 (10 creates an hour) | Reported as rate limited, with QC-Link's wait; sent exactly once, never retried; no link | `AC-2.2, NFR-2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (the wait in seconds is asserted) · walked live (J2 asserts the refusal kind, it does not count requests) |
| FC-SHARE-17 | `EG` | QC-Link answers 429 with `Retry-After: 3600` | The wait is stated in words a person can read (today it says 3600 seconds, which is accurate but awkward) | `AC-2.2` | `[AUTOMATABLE]` gate 4 (a known nit; asserts the wording once it is improved) |
| FC-SHARE-18 | `BVA` | QC-Link reports contract 2.50, 2.51, 2.52 and an unreadable version | 2.50 and unreadable: create refused naming 2.51, no request sent; 2.51 and 2.52 proceed | `AC-2.3` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (2.50 and 2.51 covered; unreadable and 2.52 rely on the shared `supportsFeature` tests) |
| FC-SHARE-19 | `EP` | Start with a read token | `create_cycle_report_share` is not offered; `list_cycle_report_shares` is | `AC-2.4, AC-3.5` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (A1–A2) |
| FC-SHARE-20 | `EP` | Create as a project Viewer on a read-write token | QC-Link's 403 reaches the client as an error with the reason `refused`; no link | `AC-2.4` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (H1) |
| FC-SHARE-21 | `EP` | Create for a cycle id that does not exist | `not_found` shown as received, not as success | `AC-2.5` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (I1) |
| FC-SHARE-22 | `EG` | Project or cycle id containing `#`, `?`, `/` or a space | The id is encoded into the path; the request goes to the route asked for, never a shorter one | `AC-2.5` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (`#`, `?`, `/` and a space) |
| FC-SHARE-23 | `EG` | Empty `projectId` or `cycleId` | Refused at the boundary; nothing sent | `AC-2.5` | `[AUTOMATABLE]` gate 4 |
| FC-SHARE-24 | `EG` | A project id that belongs to another company | QC-Link's not found shown as received, never a permission message or an empty list | `AC-2.5` | `[AUTOMATABLE]` gate 4 (needs two companies; the backend proves the rule, this proves the server passes it on) |
| FC-SHARE-25 | `EP` | List a cycle with links | Each link: id, state, who made it, created and expiry dates, what it shows, view count, last viewed, last four characters | `AC-3.1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (every field) · walked live (G1–G3) |
| FC-SHARE-26 | `EP` | List a cycle that has never been shared | `count: 0` and an empty list, stated plainly; not a refusal | `AC-3.1` | `[AUTOMATABLE]` gate 4 (seen live, A3, not asserted in a unit test) |
| FC-SHARE-27 | `EP` | List a cycle holding an active, an expired and a revoked link | Each is listed with its own state; expired and revoked are not hidden; the revoked one carries its revocation time | `AC-3.1` | `[AUTOMATABLE]` gate 4 (only an active link is exercised today; a revoke needs the web app) |
| FC-SHARE-28 | `EP` | List while the company has public reports off | The links are still listed and the answer says new links cannot be made until a Company Admin turns reports on | `AC-3.2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · A3 in the live walk ran on a cycle with no links, so listing existing links while sharing is off was not seen live |
| FC-SHARE-29 | `EG` | QC-Link's list answer carries `token`, `tokenHash` or `snapshot` on a row | None of them reaches the output; only the last four characters do | `AC-3.3, NFR-1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (G3) |
| FC-SHARE-30 | `EP` | List on contract 2.50 | Refused naming 2.51; no request sent | `AC-3.4` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |
| FC-SHARE-31 | `DT` | List as Viewer with a read token / as Tester with a read token | Viewer: QC-Link's 403 shown by name (being offered the tool is not being allowed); Tester: the list | `AC-3.5` | `[AUTOMATABLE]` gate 4 · walked live (H2) for the Viewer |
| FC-SHARE-32 | `EG` | Any refusal of either tool, and any list answer | Never contains the secret of any link made in the session | `NFR-1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (partial: a list answer never carries a secret, asserted with a secret in the server's row; refusals contain no secret only because no failure path reads one — a refusal body is echoed as QC-Link wrote it, so a test cannot plant a token there) · walked live (K1) |
| FC-SHARE-33 | `EG` | Run a create and watch the server's standard error | Startup lines only; no token, no link, no tool arguments or results | `NFR-1` | `[AUTOMATABLE]` gate 4 · walked live once (K2) |
| FC-SHARE-34 | `EP` | Count requests for one create and one list | One request each; a failed create is not repeated | `NFR-2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` · walked live (J2) |
| FC-SHARE-35 | `UC` | A Tester asks the assistant for a link to a completed cycle, sends it to a stakeholder, who opens it in a browser without an account; later the Tester revokes it in the web app and asks the assistant to list the links | A link is returned; the page opens and shows the snapshot; the opened link shows one view; after the revoke the list says `revoked` and the page no longer opens | `AC-1.1, AC-3.1, SC-1` | `[MANUAL]` needs the frontend public page and the web app's revoke button, neither of which this repo has or can drive; the page and revoke cases live in `qc-link-frontend/specs/functional/` and backend 151 |
| FC-SHARE-36 | `UC` | Refusal then success: public reports are off, the assistant explains, a Company Admin turns them on in QC-Link settings, the Tester asks again | First call refused in words with nothing created; the second creates one link; exactly one link exists | `AC-2.1, SC-3` | `[MANUAL]` the Company Admin switch is a web app screen outside this server; a half-automated version (the API call standing in for the admin) was walked live (B2, C1, D1) |
| FC-SHARE-37 | `UC` | Ask the assistant in plain words, 'give me a shareable link for cycle X', then 'also show failure messages' | It chooses `create_cycle_report_share` (not `qc_link_read`), states what is hidden, passes the link on unchanged, sets `include.failureMessages` only when asked, and reminds that anyone with the link can read it | `SC-1, NFR-1` | `[SEMI]` the tool calls and arguments can be asserted from a transcript; whether the assistant's wording is faithful and careful is a human judgement |
| FC-SHARE-38 | `EG` | Make QC-Link answer a create with 5xx, drop the connection, or answer something unreadable | The refusal says a public link may have been created and to check with `list_cycle_report_shares` before asking again; exactly one request is sent; a plain refusal (403) does not say this | `AC-2.6, NFR-2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |
| FC-SHARE-39 | `EG` | QC-Link answers a create with 400 or 401 | Passed on by name (`invalid_request`, `unauthenticated`), no link | `AC-2.5` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |
| FC-SHARE-40 | `EP` | Create with `include: {}` | No `include` is sent; QC-Link's defaults apply | `AC-1.2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |
| FC-SHARE-41 | `EG` | List a cycle of a project that belongs to another company | QC-Link's not found shown as received, never an empty list | `AC-3.1` | `[AUTO]` `src/tools/cycleReportShares.test.ts` (the server's part: passing the 404 on) |
| FC-SHARE-42 | `EG` | Look for a revoke tool, a company opt-in tool or any other report-share tool in either registry | Exactly the two tools exist; nothing else deletes or changes a company setting | `SC-3, §2` | `[AUTO]` `src/tools/cycleReportShares.test.ts` |

## Coverage

- **Requirements**: 3/3 FR, 2/2 NFR and 17/17 acceptance criteria (AC-1.1 to AC-1.6, AC-2.1 to AC-2.6, AC-3.1 to AC-3.5) have at least one case (100%); no uncovered requirement.
- **Cases**: 42 designed — 29 `[AUTO]` (69%), 10 `[AUTOMATABLE]`, 1 `[SEMI]`, 2 `[MANUAL]`. **Automated today: 29 of 42 (69%), below the 90–95% benchmark**; `[AUTO]` + `[AUTOMATABLE]` is 39 of 42 (93%), which is what the suite can reach, not what it has.
  Each `[AUTO]` names `src/tools/cycleReportShares.test.ts` (or `discovery.test.ts`) and was run: unit 904 passed on 2026-12-18. Where a case is only partly asserted its marker says what is and is not.
- **Gap list** (owner: qc-link-mcp, next maintenance of this feature): the 10 `[AUTOMATABLE]` cases have no repeatable test — most need a running QC-Link
  (gate 4: there is no `tests/integration` suite for this feature; the live walk stands in); the unit-level ones are a string and `null` expiry, the `people` and `buildDetails` keys, a wrong-length token, expiry 2 and 89, empty ids, and a list answer with no `sharingEnabled`.
  A rate-limit refusal still says "3600 seconds" (FC-SHARE-17, a known wording nit).
- **Manual and semi cases**:

| Case | Why it is not automated |
|---|---|
| FC-SHARE-35 | The public page and the web app's revoke are not in this repo; covered by the frontend and backend suites |
| FC-SHARE-36 | The Company Admin switch is a web app screen; its API half was walked live |
| FC-SHARE-37 | Faithfulness of an assistant's wording is a human judgement; its tool choice can be read from a transcript |

- **Depends on** for full traceability: backend `specs/functional/` suite for feature 151 (who may create, caps, limits, revoke, expiry) and the frontend suite for the public page (`/shared/cycle-report`). This suite covers only what the MCP server does.
