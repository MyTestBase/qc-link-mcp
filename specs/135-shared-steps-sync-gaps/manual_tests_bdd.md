# Manual BDD Test Scenarios: Shared steps end to end, and the case-sync gaps

**Feature**: `135-shared-steps-sync-gaps` · **Spec**: [spec.md](./spec.md)

Covers what automation cannot: a real MCP client against a real QC-Link, the role boundaries a unit test stubs away (a Viewer cannot create a group, a Tester cannot delete one), and the older-server fallback. Every scenario names the requirement it proves. Phase B scenarios (FR-7..FR-12) are **blocked on backend 135 / contract 2.25**.

## Preconditions

- Environment: a **local** QC-Link (Phase B: contract 2.25) from `../qc-link-backend` (`docker compose up -d postgres redis && npm run dev`), and a stub proxy reporting 2.18 / 2.24 for the fallback scenarios
- Seed data: a throwaway project with a few cases and folders; a second company's project for the not-found scenario
- Accounts: a Tester (read-write token), a **Viewer** (read-write token), a **Project Admin** (read-write token) and a read-only token

---

## FR-1

### Scenario 1.1: list, one, usage
```gherkin
Given a project with the group "Log in as Property Owner" (3 steps) used by 2 cases, and a read token
When I call get_shared_steps with no id
  And I call it with name "Log in as Property Owner"
  And I call it with that name and usage: true
Then the list shows the group with stepCount 3 and usageCount 2
  And the group read shows its 3 steps in order
  And the usage read lists both cases (key, title, status) and says 2 in all
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-1)

### Scenario 1.2: unknown name
```gherkin
Given the same project
When I ask for the name "Log in as Property Owne"
Then the answer is a refusal (not found), lists the nearest names including the real one, and is not an empty result
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-1)

### Scenario 1.3: another company's project
```gherkin
Given a project id belonging to another company
When I call get_shared_steps
Then QC-Link's not-found is shown as not found, never a permission error or an empty list
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-1)

## FR-2

### Scenario 2.1: create and repeat
```gherkin
Given a read-write token as a Tester
When I call create_shared_step with 3 steps
  And I send exactly the same call again
Then the group exists with its steps and zero users
  And the second call reports it already exists and is identical; the project still holds one group
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-2)

### Scenario 2.2: Viewer refused
```gherkin
Given a read-write token whose role in the project is Viewer
When I call create_shared_step
Then QC-Link's refusal is shown as received, as an error result
  And no group exists afterwards (checked with get_shared_steps)
  And the call was sent once
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-2)

### Scenario 2.3: a read token
```gherkin
Given a read-only token
When the client lists the tools
Then none of create_shared_step, update_shared_step, delete_shared_step is offered; get_shared_steps is
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-2)

## FR-3

### Scenario 3.1: confirm the number
```gherkin
Given a group used by 40 cases
When I call update_shared_step with a new step and no confirmUsage
  And I repeat with confirmUsage 40
Then the first call writes nothing and says 40 cases would change, listing ten
  And the second writes; every one of the 40 cases shows the new step when read
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-3)

### Scenario 3.2: unchanged and rename collision
```gherkin
Given two groups A and B
When I update A with what it already holds
  And I rename A to "B"
Then the first reports unchanged and writes nothing
  And the second reports already exists naming B and changes nothing
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-3)

## FR-4

### Scenario 4.1: delete unused
```gherkin
Given an unused group named "Old login"
When I call delete_shared_step with confirmName "old login"
  And I repeat with confirmName "Old login"
Then the first deletes nothing and gives the exact name and usage 0
  And the second deletes it; creating a group named "Old login" then succeeds
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-4)

### Scenario 4.2: in use
```gherkin
Given a group used by 2 cases
When I call delete_shared_step with the exact name
Then QC-Link's refusal is shown with the count 2 and the pointer to the usage read; the group still exists
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-4)

### Scenario 4.3: Tester refused
```gherkin
Given a read-write token whose role is Tester (Project Admin is required)
When I call delete_shared_step on an unused group with the exact name
Then QC-Link's 403 is shown as received, is not retried, and the group still exists
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-4)

### Scenario 4.4: one at a time
```gherkin
Given two group ids
When I pass both as id
Then the call is refused at the boundary before any request
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-4)

## FR-5

### Scenario 5.1: mixed steps
```gherkin
Given the group "Log in as Property Owner"
When I call create_test_case with steps: that group, then one inline step
Then the case, read back, shows the group's three steps then the inline step; the group's usage is 1
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-5)

### Scenario 5.2: missing group
```gherkin
Given no group named "Nope"
When I call create_test_case with a {sharedStep: "Nope"} step and a new folderPath
Then the call is refused by name with nearest names; no case and no folder was created
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-5)

### Scenario 5.3: unchanged and replaced by copies
```gherkin
Given a case built from a group and an inline step
When I update it with the same steps
  And I update it with inline steps only (same text)
Then the first reports unchanged and no new version
  And the second reports steps changed and says references were replaced by copies
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-5)

## FR-6

### Scenario 6.1: marks
```gherkin
Given that case
When I call get_test_case
Then the three group steps carry the group's name and id; the inline step carries none; all four steps are present in order
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves FR-6)

## FR-7

### Scenario 7.1: sync with references (contract 2.25)
```gherkin
Given QC-Link 2.25 and a 3-case batch with {sharedStep} steps
When I sync it twice
  And I edit a step inside the group and sync again
Then the second answer is all unchanged
  And still all unchanged
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-7)

### Scenario 7.2: older QC-Link
```gherkin
Given a stub reporting 2.24
When I sync a case with a {sharedStep} step
Then the call is refused naming the input and contract 2.25; the stub saw no request
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-7)

## FR-8

### Scenario 8.1: provenance
```gherkin
Given QC-Link 2.25
When I sync a case with sourceDocumentPath, area, surface, declaredStatus, rationale and blockedBy
  And I read it with get_test_case
  And I sync again with one value changed
Then the six values are stored and read back
  And the repeat reports that one field as changed
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-8)

## FR-9

### Scenario 9.1: incremental list
```gherkin
Given QC-Link 2.25 and 5 cases, one edited an hour ago
When I call list_test_cases with updatedSince set to 30 minutes ago
  And I pass updatedSince "yesterday"
Then only the edited case appears, with version, last edit time and editor
  And the second call is refused before any request
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-9)

## FR-10

### Scenario 10.1: conflict
```gherkin
Given a case synced at version 3 and then edited by a person in QC-Link to version 4
When I sync it naming expectedVersionNumber 3 together with 2 other cases
Then that case is reported version_conflict with version 4, the editor and the time, and is not written
  And the 2 others are written and the call is not failed
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-10)

## FR-11

### Scenario 11.1: field-level preview
```gherkin
Given QC-Link 2.25 and a batch where 1 case differs in steps and priority
When I preview the sync
Then the row shows each changed field's stored and new value; text over the stated length is shortened and says so
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-11)

## FR-12

### Scenario 12.1: fallback
```gherkin
Given a stub reporting 2.24
When I use a provenance argument
  And I run a corpus sync with no Phase B input
Then the first is refused by name; no request
  And the second answers exactly as before this feature
```
**Result**: ☑ Pass — live walk through the SDK stdio client, 2026-11-05, local QC-Link 2.25 (and a proxy reporting 2.24 for the fallback); evidence on qc-link-mcp#56 (proves FR-12)

## NFR-1

### Scenario 1.1: tool surface
```gherkin
Given a read-write token
When the client lists the tools
Then 16 read tools and 14 write tools are offered
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves NFR-1)

## NFR-2

### Scenario 2.1: size
```gherkin
Given a project with 500 groups
When I call get_shared_steps with no arguments
Then 200 groups are shown and the answer says 500 exist
```
**Result**: ☐ Pass ☐ Fail — *partial: the 500-group and 100-step bounds are proven by unit tests only; no live size check was run on 2026-11-05* (proves NFR-2)

## NFR-3

### Scenario 3.1: real-client refusals
```gherkin
Given a Viewer read-write token and a Tester read-write token
When the Viewer calls create_shared_step
  And the Tester calls delete_shared_step
Then each refusal arrives at the MCP client as an error result carrying QC-Link's reason; neither is retried
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves NFR-3)

## NFR-4

### Scenario 4.1: idempotent
```gherkin
Given a live QC-Link
When I send the same create_shared_step, update_shared_step and update_test_case twice
Then one group exists and the case has no second version
```
**Result**: ☑ Pass — live walk through the SDK stdio client on the built server, 2026-11-05, local QC-Link 2.24 (project roles admin/Tester/Viewer + a read token); evidence on qc-link-mcp#56 (proves NFR-4)
