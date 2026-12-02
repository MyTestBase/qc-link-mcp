# Manual tests (BDD): the adoption pass uses hasSourceId (MCP 138)

Setup: a QC-Link on contract 2.28 or newer; a project with 2,200 cases that have a source ID and the `source:` label, and 3 cases that have the label only. Drive `sync_test_cases` from a real MCP client with a read-write token.

## Scenario 1 — FR-1 AC-1.1 / AC-1.2: a large, already-adopted project is not refused
- **Given** the project above on 2.28 · **When** `sync_test_cases` is called with one adopted case, one label-only case and one new case · **Then** the call is not refused, `adopted` is 3, one case is created, two are unchanged, none failed — and the read the pass made asked for `labels=source:` and `hasSourceId=false`.

## Scenario 2 — FR-1 AC-1.4: a row that already has a source ID is never written
- **Given** a QC-Link (or stub) that ignores the filter and returns adopted rows · **When** the pass runs · **Then** only the rows without a source ID are written.

## Scenario 3 — FR-2 AC-2.1: the cap still protects
- **Given** more than 2,000 label-only cases on 2.28 · **When** `sync_test_cases` is called · **Then** it is refused before any write, the text says the cases "have no source ID", and it still names a backend backfill.

## Scenario 4 — FR-2 AC-2.2 / FR-3 AC-3.1: an older QC-Link keeps the earlier behaviour
- **Given** QC-Link 2.24–2.27 and more than 2,000 labelled cases · **When** `sync_test_cases` is called · **Then** no `hasSourceId` is sent, the call is refused as before, and the text says contract 2.28 would lift the limit.

## Scenario 5 — FR-2 AC-2.3: below 2.24 nothing runs
- **Given** QC-Link 2.23 · **When** `sync_test_cases` is called · **Then** no adoption read or write is made.

## Scenario 6 — negative path: a read-only token
- **Given** a read-only token · **When** the client lists tools · **Then** `sync_test_cases` is not offered, and calling it directly is refused ("Tool sync_test_cases not found").
