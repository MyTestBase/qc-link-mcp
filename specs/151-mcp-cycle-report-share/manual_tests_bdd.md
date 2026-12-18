# Manual / BDD scenarios — 151-mcp-cycle-report-share

## Scenario: create a link with defaults (FR-1)
Given a read-write token, a cycle, and QC-Link at contract 2.51
When the user asks for a shareable link
Then one link is created, the answer shows the full address, 30-day expiry and that everything is hidden
And the answer says anyone with the link can read it and that the address is not shown again

## Scenario: choose visibility and expiry (FR-1)
Given the same setup
When the user asks for 7 days with failure messages shown
Then QC-Link records 7 days and failureMessages true, and the answer says so

## Scenario: company has not opted in (FR-2)
Given the company has public reports off
When a link is requested
Then the answer says a Company Admin must turn it on, and nothing was created

## Scenario: limits (FR-2)
Given 20 active links, or the 11th create in an hour
Then the refusal says which limit, and nothing is retried

## Scenario: old QC-Link and read token (FR-2, FR-3)
Given QC-Link below 2.51, both tools are refused naming 2.51
Given a read token, create is not offered and list is

## Scenario: list (FR-3)
Given a cycle with an active, an expired and a revoked link
Then each is listed with state, dates, what it shows, view count, and last four characters
And no address, hash or snapshot appears
