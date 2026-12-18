# Plan: Public cycle-report share links in the MCP

**Feature**: `151-mcp-cycle-report-share` · **Spec**: [spec.md](./spec.md)

## Approach

Two tools in one new file `src/tools/cycleReportShares.ts`, no new client class.

- `create_cycle_report_share` joins `WRITE_TOOL_REGISTRY` (cap raised 18 → 19). It `post`s the body
  `{expiresInDays?, include?}` to `/projects/{p}/test-cycles/{c}/report-shares`. Defaults are not sent:
  QC-Link's own defaults (30 days, everything hidden) apply, so the tool never widens disclosure.
- `list_cycle_report_shares` joins `TOOL_REGISTRY` (read cap raised 21 → 22; 106 AC-9.1 amended as
  earlier features did). It `get`s the same path and maps rows through an allow-list so a stray
  `token`/`tokenHash`/`snapshot` field is dropped (NFR-1).
- A new contract feature `cycleReportShares: '2.51'` in `src/client/version.ts`; `NEWEST_USED_CONTRACT`
  becomes 2.51. Both tools check `client.supports('cycleReportShares')` and refuse locally first.
- The web address: `Discovered` gains `webUrl`; `startup` derives `webOrigin` (same local-host rule as
  `tokenPageFor`) and passes it in the client options; the client exposes `webOrigin`. The link is built
  only for display, never requested.
- Refusals: the create tool re-words `PUBLIC_REPORTS_DISABLED`, `SHARE_LIMIT_REACHED` and 429 for the user.
  QC-Link's `code` is read from the failure message when the client keeps it (checked in T1.1).

## Risks
- The client may not surface the backend `code`; if so match on the message text and 403/409 status, tested.
- Registry cap tests, README tool tables and the readme test must be updated with the counts.
