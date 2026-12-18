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
  - evidence: unit: 17 tests in `src/tools/cycleReportShares.test.ts` at first review (27 after the functional-case fixes) (defaults send an empty body; expiresInDays and include sent as given; 0/91/-1/1.5 refused at the schema; unknown include key refused; missing web address gives the secret and how to build the link; one request per call, two calls make two links; answer without a usable secret is refused; below 2.51 refused naming 2.51 with no request; PUBLIC_REPORTS_DISABLED and SHARE_LIMIT_REACHED worded; 429 passed on unretried; no refusal contains the token). Full suite 891 passed at that point (904 after the functional-case fixes) (47 files), `tsc`, `npm run lint` zero warnings, `npm run build`, `npm audit --omit=dev` 0. integration and live open: no local QC-Link could run (Docker Desktop paused 2026-12-18). live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link backend built from main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (script `live-walk.mjs`, results `live-walk-2026-12-18.md`).

- [ ] **T1.2** Web address discovery: `webUrl` in discovery, `webOrigin` on the client, contract feature `cycleReportShares` 2.51 — `FR-1`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `src/client/discovery.ts`, `src/client/QcLinkClient.ts`, `src/client/version.ts`, `src/client/errors.ts`, `src/server.ts`
  - evidence: unit: `webOriginFor` and `webUrl` discovery wired in `src/server.ts`; contract feature `cycleReportShares` 2.51 and `NEWEST_USED_CONTRACT` 2.51 pinned in `version.test.ts` and `feature144.test.ts`. 3 `webOriginFor` tests in `discovery.test.ts`. live open. live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link backend built from main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (script `live-walk.mjs`, results `live-walk-2026-12-18.md`).

- [ ] **T1.3** `list_cycle_report_shares`: read tool, allow-listed rows, sharing-off note — `FR-3`, `NFR-1`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [ ] integration · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `src/tools/cycleReportShares.ts`, `src/tools/registry.ts`
  - evidence: unit: list answers are allow-listed (a token, tokenHash and snapshot in the server answer never reach the output), sharing-off note, one request, refused below 2.51. live open. live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link backend built from main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (script `live-walk.mjs`, results `live-walk-2026-12-18.md`).

- [ ] **T1.4** Docs: README tool tables, CLAUDE.md counts, caps and registry tests — `FR-1`, `FR-3`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: docs and counts only) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] deploy (gate 9 not pursued, owner ruling 2026-11-04)
  - files: `README.md`, `CLAUDE.md`, `src/report.ts`, `src/tools/registry.test.ts`, `src/writeSurface.test.ts`, `src/readme.test.ts`
  - evidence: unit: README tables and counts (22 read, 19 write, 41 in all), CLAUDE.md counts, `readme.test.ts` and the registry caps updated; 891 passed. Its live gate closes with T1.3's walk (the same session reads the README claims against the real tools). live: 2026-12-18, real stdio MCP client (SDK Client + StdioClientTransport on dist/index.js) against a local QC-Link backend built from main 5e2aa7b, API contract 2.51, fresh database, 29/29 checks passed (script `live-walk.mjs`, results `live-walk-2026-12-18.md`).

- [ ] **T1.V** Phase verification — full gate run, confirm FR-1 to FR-3 demonstrably met
  - evidence:
