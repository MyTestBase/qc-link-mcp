# Plan: MCP Write Surface — cycles, results and cases

**Feature**: `128-mcp-write-surface` · **Spec**: [spec.md](./spec.md) (Approved 2026-11-02) · **Issue**: qc-link-mcp#36

## Architecture

```
tool (write group) ──► QcLinkWriteClient ──► QC-Link REST API
   │                      │  extends QcLinkClient; adds post/put only
   │                      └─ write guard runs first; one attempt, never retried
   └─ declares schema, validates at the boundary, maps to the API, renders the outcome
```

- `QcLinkClient` is **unchanged in what it can do**: it still has only `get`. `QcLinkWriteClient` is a
  subclass built by `start()` **only** when startup introspection reported `read_write` (FR-1), so the
  read client, the read tools and the escape hatch can never write. Spec 106's FR-14 test still passes
  as written.
- The base request method gained `method` and `body` parameters (protected); the retry loop stays in
  `get()`, so a write is sent exactly once (TD-4).
- Write tools live in `WRITE_TOOL_REGISTRY` (`src/tools/writeRegistry.ts`), separate from the read
  registry (TD-3). `buildServer` registers them only when given a write client.
- `FailureKind` gains `invalid_request` (400/422) carrying QC-Link's field errors, so a refused write
  says what to fix; 409 and the rest keep their existing wording plus QC-Link's own message.

## Phases

1. **Client and gating** — write client, guard, `invalid_request`, write registry, server wiring, the
   read-write line in the assistant's instructions. (FR-1, FR-6)
2. **Cycles and results** — `create_test_cycle` (key resolution, folder selection, preview/confirm,
   default dates), `record_test_results` (per-item outcomes, `blocked` refused by name, cycle totals). (FR-2, FR-3)
3. **Cases** — `create_test_case` (folder path ensured, source-ID label with exact-match confirmation,
   steps), `update_test_case` (diff before write, version check, source label preserved). (FR-4, FR-5)
4. **Docs and verification** — README writing section and `example-functional-cases` mapping (FR-7);
   live walk through a real MCP client on the local `example-local` project.

## Decisions made while planning

- **Exact label match.** Verified in the backend that the case list's `labels` filter is a substring
  match; the tool narrows by it, then confirms the label on the returned rows (TD-5, AC-4.3).
- **Optimistic concurrency.** `update_test_case` sends the version it read (`expectedVersionNumber`); a
  concurrent edit is a 409 the user sees, not a silent overwrite.
- **Rate limits are a real limit.** A case add costs about three requests, so ~100 cases/min per token
  at QC-Link's original 300/min; raised to 1000/min (~330 cases/min) by backend#705 on 2026-11-02. Surfaced as `rate_limited` with the wait; the corpus-scale push is the next increment.

## Constitution check

| Principle | Here |
|---|---|
| III spec first | Approved 2026-11-02 before any `src/` change |
| VI no database | HTTP to QC-Link only; no driver added |
| Hard rule 4 | access is the token owner's; QC-Link enforces roles |
| Hard rule 5 | every refusal an `isError` result; none becomes an empty answer |
| Hard rule 6 | a write is never retried; no second credential |
| Hard rule 7 | the token is never logged or returned (tested) |
| Hard rule 10 | no tool deletes (one exception since 135: `delete_shared_step`, see AC-6.4); confirmation count for folder/large selections |
| Hard rule 11 | no `any` |
