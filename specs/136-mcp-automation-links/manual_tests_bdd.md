# Manual BDD Test Scenarios: MCP automation links, coverage and status-vs-link warnings

**Feature**: `136-mcp-automation-links` · **Spec**: [spec.md](./spec.md)

Covers what automation cannot: a real MCP client against a real QC-Link, the token and role boundaries a unit test stubs away (a read token, a Viewer), and an unreadable repository.

**Honest status (2026-11-11).** The walk through a real MCP client is **waived by the owner and owed in qc-link-mcp#64**; no scenario below has been run through the tools. Where the API behaviour the tool relies on was confirmed on dev through a signed-in browser session, the result line says so and nothing more. `☐` = not run.

## Preconditions

- Environment: dev `https://api.your-qc-link.example.com`, project `inn-fun-cases` (key IFC), repository `example-playwright` registered, its access token set; one existing link (`IFC-572` → `TC-PO-EXP-0015`)
- Seed data: a scratch case created for the walk and removed after it
- Accounts: a Tester with a read-write token, a Viewer with a read-write token, a read-only token

---

## FR-1

### Scenario 1.1: project and case links
```gherkin
Given the project has one link and a read-only token
When I call list_automation_links with the project only
  And I call it with the case IFC-572
Then the project read lists the link with its state and says how many are unverified
  And the case read lists only that case's links
```
**Result**: ☐ Not run through a client (#64). API read confirmed on dev 2026-11-11 (browser session): the link, state `valid`, path `docs/manual-test-cases/propertyOwner/expenses.md` (proves FR-1 AC-1.1 at the API only)

## FR-2

### Scenario 2.1: link, repeat, refusals
```gherkin
Given a scratch case with no links and a read-write token
When I call link_automation with example-playwright and TC-PO-EXP-0016
  And I repeat the call
  And I call it with TC-po-exp-0012, with TC-PO-EXP-015 and with an unregistered slug
Then the first call links and the repeat says alreadyLinked with the existing link
  And each off-rule id and the unregistered slug is refused in words before anything is written
```
**Result**: ☐ Not run through a client (#64). API confirmed on dev 2026-11-11 (browser session): link created `unverified`; a duplicate answers 409 (no `code`); a bad or 3-digit id answers 422 `AUTOMATION_CASE_ID_INVALID`; an unregistered repo answers 422 `AUTOMATION_REPOSITORY_NOT_REGISTERED` (proves FR-2 at the API only)

### Scenario 2.2: read token
```gherkin
Given a read-only token
When the tool list is read
Then link_automation, unlink_automation and verify_automation_links are not offered
```
**Result**: ☐ Not run (#64)

## FR-3

### Scenario 3.1: unlink one link
```gherkin
Given the scratch case with one link and a read-write token
When I call unlink_automation with the case and that link's repository and id
  And I call it again
Then the link is removed and the case and its automationStatus are unchanged
  And the second call says there was nothing to remove, not an error
```
**Result**: ☐ Not run through a client (#64). API confirmed on dev 2026-11-11 (browser session): DELETE of the link answered 200, the list was then empty, `automationStatus` stayed `not_automated` (proves FR-3 at the API only)

## FR-4

### Scenario 4.1: coverage and gaps
```gherkin
Given a read-only token
When I read the project's automation coverage and gaps through qc_link_read
Then coverage returns totalTestCases, linkedTestCasesCount and the per-repository breakdown
  And gaps returns one bounded page and says how many more exist
```
**Result**: ☐ Not run through a client (#64). Coverage read on dev 2026-11-11 (browser session): 4,666 cases, 1 linked, `example-playwright` 1 (proves FR-4 AC-4.1 at the API only)

## FR-5

### Scenario 5.1: verify, readable and unreadable
```gherkin
Given a read-write token and a repository with its access token set
When I call verify_automation_links
Then the counts of links checked, valid and stale are returned
Given the repository has no access token and no GitHub App
When I call it
Then that repository is reported as not checked, with QC-Link's reason, and no link changes
```
**Result**: ☐ Not run through a client (#64). Verify answered `Checked 1 link in 1 repository: 1 valid, 0 stale` on dev 2026-11-11 (UI, readable repository); the unreadable case was seen earlier the same day: `1 not checked` with "no access token is set" (proves FR-5 AC-5.1/5.2 at the API only)

## FR-6

### Scenario 6.1: links travel with a case
```gherkin
Given a read-write token
When I call create_test_case with automationLinks [{repo: example-playwright, caseId: TC-PO-EXP-0016}]
  And I call it with one off-rule id
  And I run sync_test_cases as a dry run with automationLinks, then for real, then again
Then the case is created and linked, and the off-rule one is reported on its case while the case is still written
  And the dry run writes nothing and lists the links each case would gain
  And the second sync reports unchanged
```
**Result**: ☐ Not run (#64)

## FR-7

### Scenario 7.1: warnings, never repairs
```gherkin
Given a case marked automated with no link, a case with a link marked not_automated, and a case with a stale link
When I read them with list_automation_links
Then each carries automated_without_link, link_on_not_automated and stale_link respectively
  And no case's automationStatus or link has changed
```
**Result**: ☐ Not run (#64)

## FR-8

### Scenario 8.1: refusals shown as received
```gherkin
Given a Viewer with a read-write token
When I call link_automation
Then QC-Link's 403 is shown unaltered with a statement that nothing was changed
```
**Result**: ☐ Not run (#64)
