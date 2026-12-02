# BDD Scenarios: MCP Read Surface over QC-Link

**Feature**: `106-mcp-read-surface` · **Spec**: [spec.md](./spec.md) · **Issue**: innago-property-management/qc-link-mcp#4
**Functional cases**: [`../functional/read-surface/functional-cases.md`](../functional/read-surface/functional-cases.md) — FC-MCP-58, FC-MCP-41

Gate 5, and gate 8's evidence. Both journeys were walked **through a real MCP client** (`@modelcontextprotocol/sdk`'s `Client` over `StdioClientTransport`) against a **real QC-Link** running locally on the merged backend (`e19b6e6`).

The constitution is explicit that a unit test calling a tool handler is not gate 8: it skips the protocol layer and the tool schemas the model actually sees, which is where this repo's bugs will live.

---

## Scenario 1 — A QA reads their own project from inside an assistant (FC-MCP-58)

```gherkin
Feature: QC-Link is reachable without leaving the editor

  Scenario: Connect, orient, and read
    Given a QA holding a QC-Link personal access token
    And an MCP client configured to launch qc-link-mcp with that token
    When the client starts the server
    Then the handshake completes and the tool surface is advertised

    When the QA asks which projects they can see
    Then they get the projects their QC-Link account can see, and no others

    When they ask what test cases exist in one of them
    Then they get the cases, each with its key and title
    And the answer says how many there are in total
```

**Walked 2026-09-17.**

```
TOOLS ADVERTISED: 14
  list_projects, get_project, search_project,
  list_requirements, get_requirement, list_uncovered_requirements,
  list_test_folders, list_test_cases, get_test_case,
  list_test_cycles, get_test_cycle,
  list_issues, get_issue,
  qc_link_read

=== list_projects ===
  total=1  Showing all 1.
  · ECOM  E-Commerce Platform

=== list_test_cases ===
  total=3  Showing all 3.
  · ECOM-3 Partial refund leaves the remainder capturable
  · ECOM-2 Refund is rejected when the payment is already refunded
  · ECOM-1 Refund a captured payment in full

=== search_project (query: "login") ===
  totalFound=0
  Nothing matched. This is an empty result, not a refusal — the search succeeded.
```

**Pass.** Fourteen tools, inside FR-9's cap of fifteen. Every collection stated its total and whether more remained.

The search result is worth noting rather than skipping: it found nothing, and **said so in a way that cannot be confused with a refusal**. That is AC-8.2, and it is the control that stops "never mask a refusal" being satisfied by a server that errors on everything.

---

## Scenario 2 — A refusal reaches the user as a refusal (FC-MCP-41) — **the mandatory negative path**

This is the scenario the constitution requires before gate 8 can close, and the one this whole feature is shaped around. Hard rule 5: *never mask a refusal.* A tool that returns `[]` where QC-Link returned 403 tells the model "there is nothing there", and the model then tells a QA their project has no test cases — a confident wrong answer, which is worse than an error.

```gherkin
Feature: The assistant is never told "empty" when it means "not allowed"

  Scenario: A role refusal
    Given a QA whose QC-Link role is Tester
    When the assistant reads something only a Super Admin or Project Owner may read
    Then the tool reports that QC-Link refused the request
    And it says explicitly that this is not an empty result
    And it does not return an empty collection

  Scenario: Data belonging to someone else
    When the assistant asks for a project the QA cannot see
    Then the tool reports a refusal, not an absence

  Scenario: The escape hatch pointed elsewhere
    When the assistant asks the escape hatch to read another host
    Then the request is refused before it leaves the machine
    And the QA's QC-Link token is never sent to that host
```

**Walked 2026-09-17.** Tester token, reading `/audit/export` (Super Admin / Project Owner only) through `qc_link_read`:

```
QC-Link did not return data for this request.

Reason: refused
QC-Link refused this request: the account this token belongs to does not have
access to it. This is a permission result, not an empty one — do not report it
as "nothing found". (Insufficient permissions. Required role(s): super_admin,
project_owner)

This is not an empty result — do not report it as "no items found".
```

Asking for a project the account cannot see:

```
Reason: refused
QC-Link refused this request: the account this token belongs to does not have
access to it. … (Access denied - you do not have permission to access this project)
```

Escape hatch aimed at another host (`https://example.com/steal`):

```
QC-Link did not return data for this request.
```
— refused by the client **before any request was made**, so the token was never sent.

**Pass.** All three refusals surfaced. QC-Link's own message is carried through, and the wording tells the model twice not to report it as emptiness — once in the reason, once in the trailer. That redundancy is deliberate: the instruction has to survive being summarised.

---

## Gate 5 result

| Scenario | Case | Result |
|---|---|---|
| A QA reads their own project from an assistant | FC-MCP-58 | **Pass** |
| A refusal reaches the user as a refusal | FC-MCP-41 | **Pass** — gate 8's mandatory negative path |

---

## Scenario 3 — The setup path a QA actually follows (FC-MCP-58, completed)

When this file was first written, this scenario was **blocked**: step one is "generate a token in
QC-Link and copy it", and the Profile page issued a token and showed the user nothing. The tokens
used above were obtained through the API, which a QA following the README cannot do.

`qc-link-frontend` 106 shipped the same day, and the path was walked end to end.

```gherkin
Feature: A QA connects an assistant to QC-Link unaided

  Scenario: From nothing to reading test cases
    Given a QA signed in to QC-Link in a browser
    When they open Profile → API Access and generate a personal access token
    Then the token is shown to them, with a warning that it will not be shown again

    When they put that token in their assistant's MCP configuration
    Then the assistant can read their QC-Link projects and test cases
```

**Walked 2026-09-17, real browser, real backend, real MCP client.**

| Step | Result |
|---|---|
| Sign in as a Tester | Profile loads |
| Profile → API Access → Generate Token | `qclp_04e08bf8…` **displayed**, with "Copy this token now — it will not be shown again" |
| Reload the page | Value gone; the page offers generation again |
| Configure `qc-link-mcp` with that token | Server connects, 14 tools advertised |
| Ask for projects | `list_projects → ECOM E-Commerce Platform` |
| Ask for its test cases | `list_test_cases → ECOM-1, ECOM-2, ECOM-3` |

**Pass.** This is the loop `BRD-INTEG-2` §2.7 describes, and it was not possible before today.

### What is still not proved

**The fifteen-minute figure.** The person who walked it wrote the instructions, and there is no
second first time. FC-MCP-60 stays `[MANUAL]` and becomes a release-checklist item for a QA who has
not seen the README — that measures the instructions, which is the point of the requirement.
