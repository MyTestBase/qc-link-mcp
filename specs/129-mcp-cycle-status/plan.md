# Plan: MCP Cycle Status — change a cycle's status, duplicate a cycle

**Feature**: `129-mcp-cycle-status` · **Spec**: [spec.md](./spec.md) (Approved 2026-11-03; 0.3.0 amendment same day) · **Issue**: qc-link-mcp#40, #42

## Architecture

No new layer. Two tools are added to the **write group** (`src/tools/writeRegistry.ts`), run by the
existing `QcLinkWriteClient` (post/put only, write guard first, one attempt, never retried). Nothing in
`QcLinkClient` or the read registry changes.

```
update_test_cycle_status ─► GET cycle ─► [closed? refuse locally] ─► PUT {status} ─► report before/after + iteration
duplicate_test_cycle     ─► GET cycle ─► GET executions ─► preview/confirm (>50) ─► POST new cycle (name from caller)
```

- New file `src/tools/cycleStatusWrites.ts` holds both tools; the mapper `toCycleSummary` gains
  `iteration` (read from the cycle row, undefined when absent).
- **Closed is read, then refused locally.** The tool reads the cycle first (needed anyway to report the
  previous status), so the closed check costs no extra request. The PUT body carries `status` only (AC-1.4).
- **Duplicate composes the web app's steps** (TD-5): the cycle row gives description, dates, owner and
  `configurationIds`; the executions give the case ids, each once (a case has one execution per data row
  and per configuration, so its id repeats — the web app dedupes the same way). The create call sends
  `name` from the caller, `testCaseIds`, `configurationIds` only when non-empty, `ownerId`.
- **Iteration, now**: reported from the cycle row; a reopen from `completed` re-reads the cycle after the
  PUT and says whether `iteration` moved. On today's QC-Link it will not, and the answer says so
  (AC-1.6). **Iteration, later**: nothing in this feature changes when the backend bumps it — the same
  re-read reports it. No contract gate is needed because the tool only reports what it reads.

## Phases

1. **Status** — `update_test_cycle_status`, closed refusal, register both tools, update the assistant's
   write-group line and the tool-count assertions. (FR-1, FR-2, FR-4)
2. **Duplicate** — `duplicate_test_cycle`: required name, preview above 50 cases, empty-cycle refusal.
   (FR-3)
3. **Docs and verification** — README, CLAUDE.md status line, live walk through a real MCP client on the
   local QC-Link, including the first proof that the API accepts `closed`. (FR-5, NFR-1–3)

## Decisions made while planning

- **Re-read after a reopen, not a second PUT.** Reporting the iteration needs the stored value; the tool
  reads it, never computes or sends it.
- **Preview threshold reused** from 128 (`CONFIRM_ABOVE = 50`), exported from `cycleWrites.ts`, so the
  two tools cannot disagree.
- **Closed is checked on the status the API returned**, not on a cached value, so a cycle closed in the
  web app a moment ago is refused.

## Sequenced after this feature (separate issues, not tasks here)

1. **Backend** — bump `iteration` on a completed → planned/in_progress update, declare `closed`
   and validate `status`, refuse updates to a closed cycle (409 `CYCLE_CLOSED`), count `closed` in the
   stats and honour `excludeClosed`; contract minor bump.
2. **MCP follow-up** — nothing to change unless the contract gate is wanted for the bump message.
3. **Frontend** — stop sending `iteration`; drop the client-side `excludeClosed` fallback.

## Constitution check

| Principle | Here |
|---|---|
| III spec first | Approved 2026-11-03 before any `src/` change |
| VI no database | HTTP to QC-Link only; no driver added |
| Hard rule 4 | Access is the user's; the closed refusal removes capability the user lacks in the web app, adds none |
| Hard rule 10 | Neither tool deletes; a copy is one new entity |
| Gate 8 | Through a real MCP client, with the closed refusal and the read-token refusal as negative paths |
