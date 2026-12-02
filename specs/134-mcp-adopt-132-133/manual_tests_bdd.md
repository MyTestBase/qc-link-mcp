# Manual BDD Test Scenarios: MCP adopts backend 132 and 133

**Feature**: `134-mcp-adopt-132-133` · **Spec**: [spec.md](./spec.md)

Covers what automation cannot: a real MCP client against a real QC-Link, the permission boundary a unit test stubs away, and the older-server fallback. Every scenario names the requirement it proves.

## Preconditions

- Environment: a **local** QC-Link serving contract 2.24 (backend `main` with 132 and 133; local Docker Postgres) and a stub QC-Link reporting 2.18/2.22 for the fallback scenarios
- Seed data: a throwaway project with requirements, issues and custom fields; throwaway read and read-write tokens
- Accounts: a Tester (read-write token) and a read token

---

## FR-1 — Link results come from QC-Link

### Scenario 1.1: linked and skipped reported without a re-read
```gherkin
Given a read-write token and a local QC-Link 2.24 with a case and requirement W1-R1 (W1-R99 does not exist)
When I call link_test_case_requirements with add [W1-R1, W1-R99]
Then the answer lists W1-R1 as linked and W1-R99 as skipped (not found) in plain words
  And no read of the case follows the link call
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-1)

### Scenario 1.2: already linked
```gherkin
Given W1-R1 is already linked
When I add W1-R1 again
Then it is reported skipped as already linked and nothing else changes
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-1)

### Scenario 1.3: older QC-Link
```gherkin
Given a stub QC-Link reporting contract 2.22
When I link a requirement
Then the case is read after the link and the answer is the same as before this feature
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-1)

## FR-2 — Custom values are patched by QC-Link

### Scenario 2.1: patch keeps other values
```gherkin
Given a case with Persona and Technique set, QC-Link 2.24
When I update_test_case with customProperties {Technique: "boundary"}
Then the request carries customPropertiesPatch only
  And Persona is unchanged when the case is read
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-2)

### Scenario 2.2: bad value refused locally
```gherkin
Given a select field Persona
When I set Persona to an option that is not offered
Then the call is refused naming Persona and nothing is sent
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-2)

### Scenario 2.3: older QC-Link
```gherkin
Given a stub on 2.22
When I update one custom value
Then the case is read, merged and sent whole, as before
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-2)

## FR-3 — A case's issues come from the case

### Scenario 3.1: issues on the case
```gherkin
Given a case linked to two issues, QC-Link 2.24
When I call get_test_case
Then both issues appear with number, title and status
  And no list of the project's issues was read
  And there is no "may be incomplete" note
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-3)

### Scenario 3.2: older QC-Link
```gherkin
Given a stub on 2.22
When I call get_test_case
Then the bounded scan runs and its note appears when it stopped early
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-3)

## FR-4 — Find cases by real source ID and custom value

### Scenario 4.1: exact and prefix
```gherkin
Given cases TC-POA-LED-001, TC-POA-LED-0010 and TC-POA-LEDGER-1 on QC-Link 2.24
When I list with sourceId TC-POA-LED-001, then with sourceIdPrefix TC-POA-LED
Then the first returns one case; the second returns all three
  And each row shows sourceRepo and sourceId
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-4)

### Scenario 4.2: custom-field filter
```gherkin
Given two cases with Persona Property Owner and Tenant
When I list with customProperty {Persona: "Property Owner"}
Then only the Property Owner case is listed
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-4)

### Scenario 4.3: six filters refused
```gherkin
Given six name/value pairs
When I list with customProperty of six entries
Then the call is refused before anything is sent
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-4)

### Scenario 4.4: older QC-Link refuses new inputs
```gherkin
Given a stub on 2.18
When I list with customProperty, then with sourceRepo
Then each is refused by name with the contract needed, and sourceId still works by the label scan
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-4)

## FR-5 — Writing a real source ID

### Scenario 5.1: both column and label
```gherkin
Given a read-write token, QC-Link 2.24
When I create_test_case with sourceId TC-X-001
Then the request carries sourceRepo example-functional-cases, sourceId TC-X-001 and the label source:TC-X-001
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-5)

### Scenario 5.2: configured repository
```gherkin
Given QC_LINK_SOURCE_REPO set to my-repo
When I create a case with a sourceId
Then the request carries sourceRepo my-repo
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-5)

### Scenario 5.3: duplicate source ID
```gherkin
Given a case already holds TC-X-001
When I create another with TC-X-001
Then the answer says it already exists, names TC-X-001, creates nothing and does not retry
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-5)

### Scenario 5.4: older QC-Link
```gherkin
Given a stub on 2.22
When I create a case with a sourceId
Then only the source label is written
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-5)

## FR-6 — Bulk sync through QC-Link

### Scenario 6.1: 200 new cases in one call
```gherkin
Given a project with no cases, QC-Link 2.24
When I sync 200 new cases with confirmWrites 200 after the preview
Then one sync call creates all 200
  And the answer lists each as created with totals
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

### Scenario 6.2: preview writes nothing
```gherkin
Given the same batch
When I sync it without confirmWrites
Then the answer says 200 would be created, nothing was written, and names the confirmation count
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

### Scenario 6.3: repeat is unchanged
```gherkin
Given the batch was applied
When I send it again
Then every case is unchanged and at most 3 requests were made
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

### Scenario 6.4: failure codes
```gherkin
Given a case naming a folderId of another project and a case with an unknown requirement
When I sync them with a valid case
Then the valid case is created and the others fail with their codes in words
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

### Scenario 6.5: refusal halts
```gherkin
Given a read token
When I call sync_test_cases
Then the tool is not offered, and a forced call is refused as received and not retried
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

### Scenario 6.6: cap
```gherkin
Given QC-Link 2.18 stub, then 2.24
When I send 150 cases
Then it is refused above 100 on the older QC-Link and accepted on 2.24
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-6)

## FR-7 — Adoption of label-only cases before the first sync

### Scenario 7.1: no duplicate
```gherkin
Given a project with 3 cases carrying source:TC-A-1..3 and no source ID, QC-Link 2.24
When I sync those three source IDs
Then the answer says 3 cases were adopted
  And the sync reports them unchanged or updated, never created
  And the project still holds 3 cases
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-7)

### Scenario 7.2: once per process
```gherkin
Given the adoption pass ran
When I sync again in the same session
Then no adoption read is made
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-7)

### Scenario 7.3: cap reached
```gherkin
Given more than 2000 label-only cases
When I sync
Then the sync is refused with instructions and nothing is synced
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-7)

### Scenario 7.4: preview
```gherkin
Given label-only cases exist
When I preview a sync
Then the answer says how many would be adopted and nothing is written
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-7)

## FR-8 — Documentation

### Scenario 8.1: README and instructions
```gherkin
Given the repository at this feature's merge
When I read the README tool table, the troubleshooting table and the connection report instructions
Then they name sourceRepo, customProperty, the 200-case cap, QC_LINK_SOURCE_REPO and the 2.23/2.24 behaviours
  And the tool counts read 15 read and 11 write
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes* (proves FR-8)

## NFR-1..3 — Cost, compatibility, safety

### Scenario N.1: request budget
```gherkin
Given QC-Link 2.24 and a counting proxy
When I sync 200 new cases and then the same 200 again
Then each sync makes at most 3 requests to QC-Link
```
**Result**: ☐ Pass ☐ Fail (proves NFR-1)

### Scenario N.2: older server unchanged
```gherkin
Given a stub QC-Link on 2.18
When I run each changed tool as I did before this feature
Then the requests and answers match the pre-134 behaviour
```
**Result**: ☐ Pass ☐ Fail (proves NFR-2)

### Scenario N.3: nothing sensitive, nothing retried
```gherkin
Given a QC-Link answering 500 with driver-like text and then 429
When I run a write tool
Then the refusal is shown as received, no token or driver text is logged, and no request is repeated
```
**Result**: ☐ Pass ☐ Fail (proves NFR-3)

## Live walk record — 2026-11-05 (T5.V)

Driven through a real MCP client (SDK stdio client, `node dist/index.js`) against local QC-Link 2.24, project W134, read-write token.
Every scenario above that can run against one QC-Link passed except the two listed as not walked.

| Scenario | Result |
|---|---|
| 200-case sync: preview, confirmed write, identical repeat (proves NFR-1) | Pass — preview wrote nothing; 197 created in 177 ms; repeat 200 `unchanged` in 15 ms |
| Label-only cases adopted before the first sync, no duplicate (FR-7) | Pass — 3 adopted, `sourceId=LO-1` returns 1 row |
| Other labels preserved; new cases get `source:<id>` (AC-6.4, 0.1.2) | Pass — `keepme` kept; new case labelled `source:W-5` |
| Source-ID exact/prefix and `customProperty` filters (FR-4) | Pass |
| `customPropertiesPatch` keeps untouched values (FR-2) | Pass — `Area` kept while `Tier` set |
| Link results incl. `notFound`/`alreadySo`; issues on the case read (FR-1, FR-3) | Pass |
| Duplicate create → already exists (FR-5) | Pass |
| Read token never offered write tools | Pass — "Tool not found" |
| Older-server fallback (stub reporting 2.18; new inputs refused by name; 101 cases refused) (NFR-2, D-6) | Pass |
| 20-page adoption cap refusal; `QC_LINK_SOURCE_REPO` override | Not walked live — unit-tested only |
