# Tasks: Public cycle-report share links in the MCP

**Feature**: `151-mcp-cycle-report-share` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#87

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` vitest ·
`integration` tools driven against a real running QC-Link API · `bdd` scenario in manual_tests_bdd.md ·
`k6` `[~]` here · `e2e` `[~]` always · `live` exercised **through a real MCP client** against a running
QC-Link (Principle V, required before push) · `deploy` is a release here and is not pursued (owner ruling 2026-11-04)

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** · `[!]` blocked

---

## Phase 1: The two tools

- [ ] **T1.1** `create_cycle_report_share`: contract gate, body, link building, secret handling, reworded refusals — `FR-1`, `FR-2`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `src/tools/cycleReportShares.ts`, `src/tools/cycleReportShares.test.ts`, `src/tools/writeRegistry.ts`
  - evidence: unit: `src/tools/cycleReportShares.test.ts` (26 tests in the file; whole suite 905 passed, 47 files (this repo has one extra test from the by-keys feature)) covers the empty default body, expiresInDays and include sent as given, the schema boundaries, the link with and without a web address, one request per call, two links for two calls, an answer without a usable secret, the 2.51 gate, the worded PUBLIC_REPORTS_DISABLED, SHARE_LIMIT_REACHED and 429 (through the real write client), ids encoded into the path, no secret in any refusal, and an unknown create outcome saying a link may exist (AC-2.6). `tsc`, `npm run lint` zero warnings, `npm run build`, `npm audit --omit=dev` 0. integration: no `tests/integration` suite exists for this feature (open); live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link built from backend main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (`live-walk.mjs`, `live-walk-2026-12-18.md`).

- [ ] **T1.2** Web address discovery: `webUrl` in discovery, `webOrigin` on the client, contract feature `cycleReportShares` 2.51 — `FR-1`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `src/client/discovery.ts`, `src/client/QcLinkClient.ts`, `src/client/version.ts`, `src/client/errors.ts`, `src/server.ts`
  - evidence: unit: `webOriginFor` and `webUrl` discovery (4 tests in `discovery.test.ts`, all four local/non-local cells), wired in `src/server.ts`; contract feature `cycleReportShares` 2.51 and `NEWEST_USED_CONTRACT` 2.51 pinned in `version.test.ts` and `feature144.test.ts`; error mappings in `errors.ts`. integration: open, as T1.1. live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link built from backend main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (`live-walk.mjs`, `live-walk-2026-12-18.md`).

- [ ] **T1.3** `list_cycle_report_shares`: read tool, allow-listed rows, sharing-off note — `FR-3`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `src/tools/cycleReportShares.ts`, `src/tools/registry.ts`
  - evidence: unit: list answers are allow-listed (a token, tokenHash and snapshot in the server answer never reach the output), every row field, sharing-off note, one request, refused below 2.51, another company's project is a not-found. integration: open, as T1.1. live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link built from backend main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (`live-walk.mjs`, `live-walk-2026-12-18.md`).

- [ ] **T1.4** Docs: README tool tables, CLAUDE.md counts, caps and registry tests — `FR-1`, `FR-3`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: docs and counts only) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `README.md`, `CLAUDE.md`, `src/report.ts`, `src/tools/registry.test.ts`, `src/writeSurface.test.ts`, `src/readme.test.ts`
  - evidence: unit: README tables, counts (22 read, 19 write, 41 in all) and the sharing section, CLAUDE.md counts, `readme.test.ts` and the registry caps; whole suite 905 passed. Its live gate closes with T1.3's walk: the README's claims about both tools were read against the live answers in `live-walk-2026-12-18.md`.

- [ ] **T1.V** Phase verification — full gate run, confirm FR-1 to FR-3 demonstrably met
  - evidence:
