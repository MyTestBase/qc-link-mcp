---
module: read-surface
feature: "106"
slug: mcp-read-surface
brd_sources: [BRD-INTEG-2]
version: 1.0.0
status: Draft                        # Draft → Review → Approved → Maintained → Deprecated
last_updated: 2026-09-17
owner: vishal.tyagi@taazaa.com
coverage_target: 100%
automation_status: 0% automated (0/64) — 60 automatable, 93.8% automated+automatable
---

# Functional Test Cases: MCP Read Surface

**Spec**: [../../106-mcp-read-surface/spec.md](../../106-mcp-read-surface/spec.md) ·
**BDD journeys**: [../../106-mcp-read-surface/manual_tests_bdd.md](../../106-mcp-read-surface/manual_tests_bdd.md)

The black-box case suite for the read-only MCP surface. 17 requirements, 46 acceptance criteria.

**The one failure this suite exists above all to prevent** is the repo's hard rule 5: *never mask a
refusal*. A tool that returns an empty list where QC-Link returned 403 tells the model above it
"there is nothing there" rather than "you may not see this" — and the model will then tell a QA their
project has no test cases. That is worse than an error, because it is a confident wrong answer.
FC-MCP-40 to FC-MCP-45 are that rule, per refusal class.

## 1. Scope

- **Requirements covered**: FR-1 … FR-14, NFR-1 … NFR-3
- **Surfaces**: the MCP tool surface over stdio. This server has no HTTP surface of its own.
- **Roles in scope**: whatever role the configured token's owner holds. The server enforces nothing
  itself — it inherits `UserRole`, `CompanyRole` and project membership from QC-Link (spec §10).
- **Out of scope**: QC-Link's own authorization correctness (that is the backend's suites); the
  token-display screen (`qc-link-frontend` 106); every write tool (spec §2 — and FC-MCP-10 asserts
  their absence).

## 2. Test data & preconditions

| Fixture | Value |
|---|---|
| QC-Link | A **real running instance** — gate 4 forbids a mocked client |
| Token owner | A Tester in company `Acme` with access to project `Acme / Payments` |
| Foreign data | A project in company `Globex` the token's owner cannot see |
| Seeded | ≥1 requirement, ≥1 folder tree two levels deep, ≥30 test cases (enough to page), ≥1 cycle with executions, ≥1 issue |
| Large project | ≥500 test cases, for NFR-2 |

**Standing precondition**: the server is configured with `QC_LINK_API_URL` and `QC_LINK_TOKEN` and
nothing else. There is no `DB_*` variable and there must never be one.

## 3. Automation status legend

| Marker | Means | Rule |
|---|---|---|
| `[AUTO]` | Automated and running | Name the test file |
| `[AUTOMATABLE]` | Designed for automation, not yet written | Name the target gate |
| `[MANUAL]` | Cannot be automated | Reason required |
| `[SEMI]` | Partly automatable | Say which part a human judges |

Target: **100% requirement coverage**, **90–95% of cases automated**. Nothing is `[AUTO]` yet — no
code exists.

## 4. Technique legend

`EP` · `BVA` · `DT` · `STT` · `EG` · `PW` · `UC`.

---

## 5. Startup and configuration (FR-1, FR-12)

### FC-MCP-1 — a configured server completes the MCP handshake and advertises its tools

| Field | Value |
|---|---|
| **Proves** | `FR-1` / `AC-1.1`, and `FR-12` / `AC-12.1` |
| **Technique** | `EP` — valid class: address and token both present and good |
| **Layer** | MCP protocol |
| **Priority** | Critical |
| **Preconditions** | A running QC-Link at a compatible contract version; a valid token |
| **Expected** | The client completes initialisation and `tools/list` returns the surface |
| **Automation** | `[AUTOMATABLE]` — integration gate, driven through a real MCP client |

**Steps**
1. Launch the server over stdio from an MCP client.
2. Complete initialisation.
3. Call `tools/list`.

**Expected result** — handshake succeeds; the tool list is non-empty and within the FR-9 bound.

### FC-MCP-2 … FC-MCP-9 — the remaining startup classes

| Case | Technique | Condition | Expected | Proves |
|---|---|---|---|---|
| FC-MCP-2 | `EP` | `QC_LINK_TOKEN` unset | Startup reports the **missing variable by name** and advertises no tools | `AC-1.2` |
| FC-MCP-3 | `EP` | `QC_LINK_API_URL` unset | Same, naming that variable | `AC-1.2` |
| FC-MCP-4 | `EG` | Both set, address unreachable | Failure **names the configured address**, and is distinguishable from an auth failure | `AC-12.4` |
| FC-MCP-5 | `EP` | QC-Link reports an **incompatible** contract version | Reports **both** versions and the action to take; advertises no tools | `AC-12.2` |
| FC-MCP-6 | `EP` | QC-Link reports **no** version at all | Reports that compatibility cannot be established, names upgrading QC-Link as the remedy | `AC-12.3` |
| FC-MCP-7 | `EG` | Server running | **No listening port is opened** — verified from outside the process | `AC-1.3` |
| FC-MCP-8 | `BVA` | Contract version at the exact edge of the supported range | Asserted outcome; the boundary is a decision, not an accident | `FR-12` |
| FC-MCP-9 | `EG` | Token present but malformed (not a `qclp_` value) | **Superseded by feature 124 (`124-pat-token-handling` FR-1, FC-TOK-3 / FC-TOK-9) — built in T1.1:** a malformed token is now refused locally at startup, before any request, with a message that never prints it. (Formerly: startup succeeded; the first tool call reported an authentication failure.) The reason it was written still holds — startup must not *verify* the token against QC-Link before the version handshake — but a *local shape check* makes no request, so it cannot be confused with an unreachable QC-Link | `FR-2`, `AC-12.4` |

**Automation**: all `[AUTOMATABLE]` — integration gate.

> FC-MCP-7 is cheap and easy to forget. `BRD-INTEG-2` §7.2 says nothing may assume a network-reachable
> server exists; a stray `listen()` added later for "debugging" would violate that silently.

## 6. Authentication and inherited authorization (FR-2)

| Case | Technique | Scenario | Expected | Proves |
|---|---|---|---|---|
| FC-MCP-10 | `EP` | A tool call with a valid token | Returns the owner's data | `AC-2.1` |
| FC-MCP-11 | `EG` | A tool call naming a project in another company | **An error result naming a refusal** — never an empty success | `AC-2.2` |
| FC-MCP-12 | `STT` | Token revoked in QC-Link while the server is running; next tool call | Authentication failure, with **nothing served from anything the server held** | `AC-2.3` |
| FC-MCP-13 | `EG` | Inspect every tool's input schema | **No tool accepts a credential, user id or company id** — the acting user is fixed by configuration | `AC-2.4` |
| FC-MCP-14 | `DT` | The same read performed by tokens of a Viewer and a Project Owner | Each sees exactly what that role sees in QC-Link; the server adds and removes nothing | `AC-2.1`, `FR-2` |

**Automation**: all `[AUTOMATABLE]` — integration gate.

> FC-MCP-13 is a schema assertion, not a behavioural one, and it is the cheapest guard in the suite
> against the worst design drift available here: a tool that lets the model choose whose data to read.

## 7. The read tools (FR-3 … FR-8)

| Case | Technique | Scenario | Expected | Proves |
|---|---|---|---|---|
| FC-MCP-15 | `EP` | Ask for available projects | Each project the user may see, with id, name, key, status | `AC-3.1` |
| FC-MCP-16 | `EG` | Ask for a project the user may not see | Refusal, named | `AC-3.2` |
| FC-MCP-17 | `EP` | List a project's requirements | id, title, status, priority for each | `AC-4.1` |
| FC-MCP-18 | `EP` | Read one requirement | Full text **and** the test cases linked to it | `AC-4.2` |
| FC-MCP-19 | `EP` | Ask which requirements have no covering case | Exactly those | `AC-4.3` |
| FC-MCP-20 | `EG` | A requirement id from another project | Refused, not resolved | `AC-4.4` |
| FC-MCP-21 | `EP` | Ask for a project's folder tree | Folders with their parent relationships | `AC-5.1` |
| FC-MCP-22 | `EP` | List cases in a folder that has sub-folders | Includes cases in **descendant** folders; each carries id, title, priority, status, owner | `AC-5.2` |
| FC-MCP-23 | `EP` | Read one test case | Steps **in order**, each with action and expected result, plus linked requirements | `AC-5.3` |
| FC-MCP-24 | `EG` | A soft-deleted case | Not returned | `AC-5.4` |
| FC-MCP-66 | `EP` | Read a case by its key, `ECOM-142`; then with both key and id, and with neither | The case with its steps; the last two refused at the boundary; refused by name on a QC-Link older than 2.9 | `AC-5.5` |
| FC-MCP-67 | `EP` | List cases leaving out deprecated ones | No deprecated case returned; refused by name on a QC-Link older than 2.18 rather than returned unfiltered | `AC-5.6` |
| FC-MCP-25 | `EP` | List a project's cycles | id, name, status, date range | `AC-6.1` |
| FC-MCP-26 | `EP` | Read a cycle | Its executions, the case each covers, the recorded result | `AC-6.2` |
| FC-MCP-27 | `EP` | Ask for a cycle summary | Counts by result — passed, failed, skipped, not run | `AC-6.3` |
| FC-MCP-65 | `EG` | A case with both a manual and an automated result in one cycle | Counted once, by its effective status, matching QC-Link's own cycle totals; the execution shows `disagreeing` when a pass and a fail both count | `AC-6.4` |
| FC-MCP-28 | `EP` | List a project's issues | id, title, status, severity, assignee | `AC-7.1` |
| FC-MCP-29 | `EP` | Read one issue | Description plus linked cases and requirements | `AC-7.2` |
| FC-MCP-30 | `EP` | Narrow issues to open ones | Only open issues, **without fetching all of them first** | `AC-7.3` |
| FC-MCP-31 | `EP` | Free-text search across a project | Matching cases, requirements and issues, **each labelled with what it is** | `AC-8.1` |
| FC-MCP-32 | `EP` | Search matching nothing | An explicit empty result, distinguishable from a refusal and from a failure | `AC-8.2` |
| FC-MCP-33 | `EP` | Search returning many matches | Obeys the FR-10 bounding | `AC-8.3` |

**Automation**: all `[AUTOMATABLE]` — integration gate, against a real QC-Link.

## 8. Tool surface shape (FR-9, FR-14)

| Case | Technique | Scenario | Expected | Proves | Automation |
|---|---|---|---|---|---|
| FC-MCP-34 | `BVA` | Count the advertised tools | **≤ 15**, asserted by a test that fails when exceeded | `AC-9.1` | `[AUTOMATABLE]` unit |
| FC-MCP-35 | `EG` | Read every tool description | Each states the task it serves and when to prefer it over its neighbours | `AC-9.2` | `[SEMI]` — presence is automated; whether the wording actually disambiguates is a human judgement, and FC-MCP-60 measures it behaviourally |
| FC-MCP-36 | `EG` | Grep every tool name and description | **No** mention of an HTTP method, a URL or an endpoint | `AC-9.3` | `[AUTOMATABLE]` unit |
| FC-MCP-37 | `EG` | Enumerate every advertised tool | **None can issue a state-changing request to QC-Link** | `AC-14.1` | `[AUTOMATABLE]` unit |
| FC-MCP-38 | `EG` | The escape hatch, included in that enumeration | Covered by the same assertion | `AC-14.2`, `AC-11.2` | `[AUTOMATABLE]` unit |
| FC-MCP-39 | `EG` | Every tool's input schema validates its arguments | An invented argument shape is rejected at the boundary, not passed through | hard rule 8 | `[AUTOMATABLE]` unit |

> FC-MCP-37 is the guard that makes "read-only" a property rather than an intention. It must
> enumerate the **registry**, not a hand-written list — the same lesson the backend's parity sweep
> learned the hard way (see `qc-link-backend` feature 106's notes).

## 9. Never mask a refusal — the repo's hard rule 5

The most important section in this suite. Each case asserts an **error result the caller sees**, not
an empty collection.

| Case | Technique | QC-Link returns | Expected from the tool | Proves |
|---|---|---|---|---|
| FC-MCP-40 | `EG` | `401` (token revoked) | Error result naming an authentication failure | `AC-2.3` |
| FC-MCP-41 | `EG` | `403` (role refusal) | Error result naming a refusal — **not** `[]` | `AC-2.2`, hard rule 5 |
| FC-MCP-42 | `EG` | `404` (cross-tenant id) | Error result naming not-found — **not** `[]` | `AC-2.2` |
| FC-MCP-43 | `EG` | `409` (workspace mismatch) | Error result, surfaced unchanged | `FR-2` |
| FC-MCP-44 | `EG` | `429` (rate limited) | Error result saying so; **the server does not retry** | hard rule 6 |
| FC-MCP-45 | `EG` | `500` | Error result; no stack frame or QC-Link internals in what the model sees | `FR-2` |
| FC-MCP-46 | `EG` | A genuinely empty collection (`200` with `[]`) | An explicit **empty result**, and it must be **distinguishable** from every row above | `AC-8.2` |

**Automation**: all `[AUTOMATABLE]` — integration gate with a QC-Link configured to produce each
status.

> FC-MCP-46 is the control. Without it the other six can be satisfied by a tool that errors on
> everything, which would be equally useless in the opposite direction.

## 10. Bounded responses (FR-10, NFR-2)

| Case | Technique | Scenario | Expected | Proves | Automation |
|---|---|---|---|---|---|
| FC-MCP-47 | `EP` | A collection request with no size given | A bounded default page, never the whole collection | `AC-10.1` | `[AUTOMATABLE]` integration |
| FC-MCP-48 | `EP` | Any bounded result | States the total available and how to ask for the next page | `AC-10.2` | `[AUTOMATABLE]` integration |
| FC-MCP-49 | `EP` | Compare a collection entry with the same entity read by id | The entry is a **summary**; the full entity comes only from reading one | `AC-10.3` | `[AUTOMATABLE]` integration |
| FC-MCP-50 | `BVA` | Request a page beyond the end | An **empty page**, not a failure | `AC-10.4` | `[AUTOMATABLE]` integration |
| FC-MCP-51 | `BVA` | Page size at min, min-1, max, max+1 | Asserted at each boundary; an out-of-range size is refused or clamped, and the case says which | `FR-10` | `[AUTOMATABLE]` integration |
| FC-MCP-52 | `BVA` | Every read tool against the **largest** project | **No response exceeds 25,000 characters** | `NFR-2` | `[AUTOMATABLE]` integration |
| FC-MCP-53 | `EG` | Read a single case with ~100 steps | Returned **complete** — pagination bounds collections, not individual entities | `§3` edge case | `[AUTOMATABLE]` integration |

## 11. The escape hatch (FR-11)

| Case | Technique | Scenario | Expected | Proves | Automation |
|---|---|---|---|---|---|
| FC-MCP-54 | `EP` | Reach a documented read capability that has no dedicated tool | Returns the same data QC-Link would return to that user | `AC-11.1` | `[AUTOMATABLE]` integration |
| FC-MCP-55 | `EG` | Attempt a state-changing request through it | **Refused by the server itself, before reaching QC-Link** | `AC-11.2` | `[AUTOMATABLE]` unit |
| FC-MCP-56 | `EG` | A hatch call QC-Link refuses | The refusal is surfaced unchanged | `AC-11.3` | `[AUTOMATABLE]` integration |
| FC-MCP-57 | `EG` | Attempt to reach a **non-QC-Link host** through it | Refused — the hatch is an escape onto the configured QC-Link, not onto the network | `FR-11`, `§7.3` | `[AUTOMATABLE]` unit |

> FC-MCP-55 and FC-MCP-57 are where this feature's read-only guarantee is most likely to be lost.
> A passthrough that forwards a method or a host it was handed is the single easiest way to turn a
> read surface into a write surface, and a model is exactly the caller that will try it.

## 12. Setup (FR-13)

| Case | Technique | Scenario | Expected | Proves | Automation |
|---|---|---|---|---|---|
| FC-MCP-58 | `UC` | Follow the written instructions end to end | Issue the token in QC-Link → configure → start the assistant → run one query that proves it works | `AC-13.1` | `[SEMI]` — the configure-and-query half is automatable; that the *instructions* are followable is not |
| FC-MCP-59 | `EG` | Read the instructions | No step needs an administrator, a deployment change, or a database credential | `AC-13.2`, `AC-13.3` | `[AUTOMATABLE]` — assert no `DB_` string and no admin step appears |
| FC-MCP-60 | `UC` | A QA who has never used MCP follows them, timed | Issuing queries **within fifteen minutes** | `AC-13.4`, `SC-1` | `[MANUAL]` — the subject is a person who has not seen it before; there is no second first time, and no automation can produce one |
| FC-MCP-61 | `PW` | For each of three common tasks, phrase the request three different ways | The assistant picks the right tool **9 times in 10** | `SC-3`, `AC-9.2` | `[SEMI]` — invocations are captured automatically; whether the chosen tool was *right* is judged by a human |

## 13. Non-functional

| Case | Requirement | Scenario | Expected | Automation |
|---|---|---|---|---|
| FC-MCP-62 | `NFR-1` | Scan every log line and error the server emits across a full session | **The token value appears nowhere**, at any level | `[AUTOMATABLE]` integration |
| FC-MCP-63 | `NFR-1` | Revoke the token, then call a tool | Access stops immediately; no other user is affected | `[AUTOMATABLE]` integration |
| FC-MCP-64 | `NFR-3` | Measure launch to tools-advertised, including the FR-12 handshake, ten times | Slowest run **under 2 seconds** against a QC-Link on the local network | `[AUTOMATABLE]` integration |

## 14. Technique-coverage matrix

| Requirement | EP | BVA | DT | STT | EG | PW | UC |
|---|---|---|---|---|---|---|---|
| FR-1 | FC-1…3 | — | — | — | FC-7, 9 | — | FC-58 |
| FR-2 | FC-10, 14 | — | FC-14 | FC-12 | FC-11, 13, 40…45 | — | FC-58 |
| FR-3 | FC-15 | — | — | — | FC-16 | — | — |
| FR-4 | FC-17…19 | — | — | — | FC-20 | — | — |
| FR-5 | FC-21…23 | — | — | — | FC-24 | — | — |
| FR-6 | FC-25…27 | — | — | — | — | — | — |
| FR-7 | FC-28…30 | — | — | — | — | — | — |
| FR-8 | FC-31, 32 | — | — | — | FC-46 | — | — |
| FR-9 | — | FC-34 | — | — | FC-35, 36, 39 | FC-61 | — |
| FR-10 | FC-47…49 | FC-50…53 | — | — | — | — | — |
| FR-11 | FC-54 | — | — | — | FC-55…57 | — | — |
| FR-12 | FC-5, 6 | FC-8 | — | — | FC-4 | — | — |
| FR-13 | — | — | — | — | FC-59 | — | FC-58, 60 |
| FR-14 | — | — | — | — | FC-37, 38 | — | — |
| NFR-1 | — | — | — | FC-63 | FC-62 | — | — |
| NFR-2 | — | FC-52 | — | — | — | — | — |
| NFR-3 | — | FC-64 | — | — | — | — | — |

No requirement has an entirely empty row.

## 15. Coverage summary

| Metric | Value |
|---|---|
| Requirements in spec (FR + NFR) | 17 |
| Requirements with ≥1 case | 17 (**100%**) |
| Acceptance criteria in spec | 46 |
| Acceptance criteria with ≥1 case | 46 (**100%**) |
| Cases designed | 64 |
| `[AUTO]` | 0 (0%) |
| `[AUTOMATABLE]` | 60 (93.8%) |
| `[SEMI]` | 3 (4.7%) |
| `[MANUAL]` | 1 (1.6%) |
| Automated + automatable | **93.8%** — inside the 90–95% benchmark |

### Gap list

| Gap | Requirement | Why open | Owner |
|---|---|---|---|
| FC-MCP-60 cannot be automated or repeated | FR-13 / AC-13.4 | The subject is someone seeing it for the first time. Becomes a release-checklist item, run once per meaningful change to the instructions | vishaltyagi-tz |
| FC-MCP-58's UI half depends on `qc-link-frontend` 106 | FR-13 / AC-13.1 | The Profile page issues a token and **shows the user nothing** ([frontend#92](https://github.com/innago-property-management/qc-link-frontend/issues/92)). Until that ships, step one of the setup instructions cannot be completed by a QA at all | vishaltyagi-tz |
| FC-MCP-61's judgement half | AC-9.2 / SC-3 | Whether a tool description disambiguates is only answerable by watching a model choose | vishaltyagi-tz |

Requirement coverage is **100%**; these are execution gaps, not coverage gaps.

### Manual and semi-automated cases

| Case | Marker | Reason |
|---|---|---|
| FC-MCP-60 | `[MANUAL]` | Measures a person's first encounter with the instructions. There is no second first time, and a scripted run measures the script, not the instructions |
| FC-MCP-58 | `[SEMI]` | Configure-and-query is automatable; whether written instructions are followable is not |
| FC-MCP-35 | `[SEMI]` | That each description exists and names a task is automatable; whether it disambiguates from its neighbours is judged by a human, and measured behaviourally by FC-MCP-61 |
| FC-MCP-61 | `[SEMI]` | Tool invocations are captured automatically; whether the chosen tool was the right one is a human judgement |

## 16. Gate linkage

| This suite feeds | How |
|---|---|
| Gate 3 unit | FC-MCP-34, 36, 37, 38, 39, 55, 57 — registry and schema assertions, no QC-Link needed |
| Gate 4 integration | Every remaining `[AUTOMATABLE]` case, against a **real** QC-Link |
| Gate 5 bdd | FC-MCP-58 and the refusal journey → `manual_tests_bdd.md` |
| Gate 6 k6 | `[~]` — this server exposes no HTTP surface of its own |
| Gate 7 e2e | `[~]` permanently — no UI here |
| Gate 8 live | Driven through a **real MCP client**, including the mandatory role-refusal negative path (FC-MCP-41) |
| Gate 9 deploy | FC-MCP-60 becomes a release-checklist item |

## 17. Change log

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-09-17 | Initial suite — 64 cases for feature 106 |
