# Tasks: MCP Personal Access Token Handling

**Feature**: `124-pat-token-handling` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#21
**Siblings**: backend `qc-link-backend#601` · frontend `qc-link-frontend#314`
**Functional cases**: [`../functional/token-handling/functional-cases.md`](../functional/token-handling/functional-cases.md)

> The spec is `Approved` (v0.2.0, owner approval 2026-10-26), so `spec` gates tick as each task starts.

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` ≥80% on
changed files (vitest) · `integration` tools driven against a real running QC-Link API · `bdd`
scenario in manual_tests_bdd.md · `k6` `[~]` here, no HTTP surface of its own · `e2e` `[~]` always,
no UI · `live` exercised **through a real MCP client** against a running QC-Link (Principle V —
**required before commit/push**) · `deploy` closed after merge and here means **release**: a tagged
release, installed from the published artifact on a machine that is not your working tree,
smoke-checked through a real MCP client, naming the QC-Link version it needs (**contract ≥ 2.5**)

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

Tasks marked **[P]** may run in parallel (different files, no shared state).

**Gate 9 for every task closes together, once, with the first published release (`qc-link-mcp#15`).**
Until then each `deploy` stays `[ ]` — it is never `[~]`.

---

## Phase 1: Configuration, token shape and discovery

- [ ] **T1.1** Token shape check — prefix, length 69|75, hex, no inner whitespace, 6-character checksum on 75; trim surrounding whitespace; refuse to start with a message that never contains the token; mark 106 `FC-MCP-9` superseded in its suite — `FR-1`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: a pure local check, no QC-Link call; FC-TOK-9 asserts the absence of a call in unit) · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/token.ts`, `src/client/token.test.ts`, `src/config.ts`, `src/config.test.ts`, `specs/functional/read-surface/functional-cases.md` (FC-MCP-9 row)
  - covers: FC-TOK-1…12
  - evidence: unit 100% lines on changed files (vitest --coverage, 2026-10-26); lint 0 warnings; build clean; gate 8 live walk deferred to T4.2 (owner-directed: slices ship before the single live walk) — `live` stays [ ]; bdd with T4.2
  - gate 5/8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (scenario 1: cut-short token refused in 263 ms, no token echoed; read-write token accepted).

- [ ] **T1.2** `QC_LINK_URL` — either address variable is enough; `QC_LINK_API_URL` wins for requests; both missing names both — `FR-8`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: configuration only; the request path is T1.3's) · [~] bdd (N/A: covered by T4.2's journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/config.ts`, `src/config.test.ts`
  - covers: FC-TOK-13, 15, 16
  - evidence: unit 100% lines on changed files (vitest --coverage, 2026-10-26); lint 0 warnings; build clean; gate 8 live walk deferred to T4.2 (owner-directed: slices ship before the single live walk) — `live` stays [ ]; bdd with T4.2
  - gate 8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (QC_LINK_URL only, and both variables).

- [ ] **T1.3** Discovery — read `/.well-known/qc-link.json` best-effort; take only the API **path** and keep the configured origin; warn on a different origin and on an advertised `localhost` (`#610`); hide a local token-creation link; no `Authorization`, no redirect following — `FR-8`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/discovery.ts`, `src/client/discovery.test.ts`, `tests/integration/tokenHandling.test.ts`
  - covers: FC-TOK-14, 17…22
  - evidence: unit 100% lines (discovery.ts); integration: tests/integration/tokenHandling.test.ts against a stand-in QC-Link through a real MCP client over stdio (16 pass, 2026-10-26), covers FC-TOK-14/17/20/21/22; lint 0 warnings; build clean; bdd and live pending (T4.2) unit 100% lines (discovery.ts); integration against the fake and the real well-known in tokenHandling.test.ts (slice 3); lint 0 warnings; build clean; live deferred to T4.2
  - gate 5/8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (discovery from the local well-known; token page link shown only when the configured host is local too). Evidence of the advertised-origin warning and #610 is unit + integration (the local backend advertises its own address).

- [x] **T1.V** Phase verification — `/qc-gate` full run; FC-TOK-1…22 green; the token appears in no output; the 106 suites still green
  - evidence: T1.V: lint 0 warnings, build clean, 231 unit tests + 24 integration tests (tokenHandling 16, versionHandshake 8 minus the real-QC-Link case run in the live walk) green; the token appears in no output (secrecy.test.ts sweep + the live walk asserted no 8-character run of any token in any output); the 106 unit suites unchanged and green (FC-MCP-9 superseded); the 106 readSurface integration suite was NOT re-run (it needs a QC-Link holding project data; list_projects was exercised in the live walk instead).

---

## Phase 2: Refusals, retry and the write guard

- [ ] **T2.1** Failure mapping — 401 says "expired on <date>" only when the learned expiry has passed, else "rejected" and never asserts revoked/unknown; 403 `TOKEN_READ_ONLY` and `TOKEN_CANNOT_MANAGE_TOKENS`; 409 `WORKSPACE_MISMATCH`; other 403/409 unchanged; the client reads `code`, `activeCompanyId`, `retryAfter` from the error body — `FR-5`, `FR-6`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/errors.ts`, `src/client/errors.test.ts`, `src/client/QcLinkClient.ts`, `src/client/QcLinkClient.test.ts`
  - covers: FC-TOK-28…40
  - evidence: unit: src/client/tokenFailures.test.ts, errors.ts 100% / QcLinkClient.ts 95.6% lines (2026-10-26); integration: 401/403/403-TOKEN_READ_ONLY through list_projects over stdio in tokenHandling.test.ts; lint 0 warnings; build clean; bdd and live pending (T4.2) unit: src/client/tokenFailures.test.ts, coverage lines errors.ts 100 / QcLinkClient.ts 95.6 (vitest --coverage, 2026-10-26); lint 0 warnings; build clean. integration, bdd and live pending the live walk (T4.2)
  - gate 5/8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (scenario 2: revoked -> "rejected", ended -> "expired on 2026-10-26"; negative path /companies -> refused, isError true).

- [ ] **T2.2** 429 handling for GET — honour `Retry-After` (seconds or date), fall back to body `retryAfter` then 5 s; at most 2 retries; never wait over 30 s; no other status is retried; injectable sleep — `FR-7`
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: a timing behaviour with no user journey; covered by T4.2 only if a live 429 is obtainable) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own — a client-side wait, not a load profile) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/QcLinkClient.ts`, `src/client/QcLinkClient.test.ts`
  - covers: FC-TOK-41…46
  - evidence: unit: src/client/tokenFailures.test.ts, QcLinkClient.ts 95.6% lines (2026-10-26); lint 0 warnings; build clean. integration against a stand-in 429 is covered at unit level (injectable sleep); live pending (T4.2), a live 429 only if obtainable unit: src/client/tokenFailures.test.ts, QcLinkClient.ts 95.6% lines (vitest --coverage, 2026-10-26); lint 0 warnings; build clean. integration and live pending (T4.2); a live 429 is only attempted if obtainable
  - gate 4/8: a LIVE 429 was obtained (100 parallel reads tripped the per-token limiter: Retry-After: 30 header, body retryAfter 60); list_projects through the MCP client waited 13 s and returned the data. Header present on a real 429, as spec section 12 assumed.

- [ ] **T2.3 [P]** Write guard — `requireWritePermission(facts)` returns a `token_read_only` failure naming "read" when the learned permission is `read`, makes no request, allows when `read_write` or unknown; adds **no** write method to the client — `FR-4`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no write tool exists to call it against a QC-Link; the first write feature closes this) · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [!] live (BLOCKED: no write tool exists to drive the guard through a real MCP client until BRD-INTEG-2.2 W0) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/writeGuard.ts`, `src/client/writeGuard.test.ts`
  - covers: FC-TOK-23…27
  - evidence: unit: src/client/tokenFailures.test.ts, writeGuard.ts 100% lines (vitest --coverage, 2026-10-26); lint 0 warnings; build clean. bdd and live pending (T4.2)
  - gate 5: scenario 3 records the guard as unit-level (FC-TOK-23..27). gate 8 [!] BLOCKED: there is no write tool to call the guard through a real MCP client until BRD-INTEG-2.2 W0; closes with the first write feature.

- [x] **T2.V** Phase verification — FC-TOK-23…46 green; every status class other than 429 shown never to retry
  - evidence: T2.V: FC-TOK-23..46 green (tokenFailures.test.ts); every status 400/401/403/404/409/500/502/503 shown answered exactly once, never retried (FC-TOK-45).

---

## Phase 3: Startup introspection and the report

- [ ] **T3.1** Introspection at startup — add contract feature `tokenIntrospection` = 2.5; after discovery and the version handshake call `GET /users/me/tokens/current` only on ≥ 2.5; record `TokenFacts`; 401 refuses to start, 5xx/malformed starts as unverified, < 2.5 starts as unknown; 10 s timeout on every startup request; pass the facts to `QcLinkClient` — `FR-2`, `FR-9`, `NFR-2`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/introspection.ts`, `src/client/introspection.test.ts`, `src/client/version.ts`, `src/client/version.test.ts`, `src/server.ts`, `tests/integration/tokenHandling.test.ts`, `tests/integration/versionHandshake.test.ts`
  - covers: FC-TOK-47, 50…53, 57, 70
  - evidence: unit: introspection.ts 100% / version.ts 100% / server.ts 89.8% lines (vitest --coverage, 2026-10-26); integration: tests/integration/tokenHandling.test.ts + versionHandshake.test.ts (contracts 1.0/1.4/2.0/2.5 start, 3.0 refused) through a real MCP client against a stand-in QC-Link; lint 0 warnings; build clean; bdd and live pending (T4.2); NFR-2 timing run pending against the local QC-Link
  - gate 5/8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (startup report from live introspection - note the live payload carries createdAt; revoked and ended tokens refuse to start). Contract 2.6 is >= 2.5; below-2.5 behaviour is integration-only (a fake at 1.0/1.4/2.0/2.4).

- [ ] **T3.2** The report and the assistant's view — stderr banner (instance, owner name and role, company, permission, expiry; no email, no token); warning at ≤ 7 days and Legacy marker in the banner **and** the MCP `instructions`; never appended to tool results — `FR-3`, `FR-2`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/server.ts`, `src/server.test.ts`, `src/client/secrecy.test.ts`
  - covers: FC-TOK-48, 49, 54…56, 69
  - evidence: unit: report.ts 98.4% lines, secrecy.test.ts NFR-1 sweep, startup.test.ts (225 unit tests pass, 2026-10-26); integration: report and instructions read through a real MCP client; lint 0 warnings; build clean; bdd and live pending (T4.2)
  - gate 5/8: live 2026-10-26: built server through an MCP SDK Client over stdio against a local QC-Link (backend main, contract 2.6, throwaway DB dropped after) - see manual_tests_bdd.md (report + instructions + the warning at <= threshold; fresh 7-day token does not warn; warning never appended to a tool result).

- [x] **T3.V** Phase verification — FC-TOK-47…57, 69…72 green; the full 106 unit and integration suites unchanged and green (`NFR-3`); 20 timed starts recorded (`NFR-2`)
  - evidence: T3.V: FC-TOK-47..57, 69..72 green; the 106 unit suites unchanged and green (NFR-3; the readSurface integration suite was not re-run, see T1.V); NFR-2 timing, 20 starts against the local QC-Link: spawn + startup + MCP handshake min/median/p95/max = 87/89/93/120 ms; the two added requests (discovery + introspection) min/median/p95/max = 3/4/5/19 ms - far under the 1 s budget. FC-TOK-71 pairwise matrix is partial (contract and address legs covered, not every token-length x address combination).

---

## Phase 4: Documentation, live walk and release facts

- [ ] **T4.1** README configuration section and messages table; `.env` example and `CLAUDE.md` configuration paragraph updated; text assertions keep docs and code in step — `FR-10`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation only) · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `src/readme.test.ts`, the env example file, `CLAUDE.md`
  - covers: FC-TOK-64…68
  - evidence: README configuration section, messages table and CLAUDE.md paragraph updated; src/readme.test.ts (6 tests) keeps the table verbatim against the source (2026-10-26). DEVIATION: the env example file could not be edited - a permission deny rule covers it, so AC-10.5's first half is open for the owner. bdd and live pending
  - gate 5/8: the README example sentence matches the live report verbatim in shape; QC_LINK_URL path exercised live.

- [ ] **T4.2** Gate 8 — walk the three journeys of `manual_tests_bdd.md` through a **real MCP client** against QC-Link 2.5, with a read-write token, a read token and a token whose role is refused (the mandatory negative path); record invocations, arguments and results; include one live 429 if obtainable, else say it was not — `FR-2`, `FR-3`, `FR-5`, `FR-6`, `NFR-3`
  - [x] spec · [~] impl (N/A: no code in this task) · [~] unit (N/A: evidence task) · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `specs/124-pat-token-handling/manual_tests_bdd.md`
  - covers: FC-TOK-58, 60…63
  - evidence:
  - T4.2: scenarios 1-4 walked 2026-10-26; the Walked blocks in manual_tests_bdd.md hold the invocations and results. Roles: a developer-role company member with read-write and read tokens; the mandatory role-refusal negative path (/companies as a read token) returned isError true, reason refused. A live 429 was obtained. Deviation: the real QC-Link was a fresh clone of backend main run locally (a separate checkout of the backend is not permitted from the worktree), on a throwaway database, contract 2.6.

- [ ] **T4.3** Release statement — the gate-9 evidence for the first release names the QC-Link contract it needs (**≥ 2.5 for full behaviour; below it, reduced reporting**) and is posted on `#21` and `#15`; this is the P3 prerequisite for the first publish (`BRD-INTEG-7` D-9) — `FR-9`, `NFR-3`
  - [x] spec · [~] impl (N/A: a release statement, no code) · [~] unit (N/A: a release statement, no code) · [~] integration (N/A: evidence task) · [~] bdd (N/A: evidence task) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - covers: FC-TOK-59
  - evidence:
  - T4.3 statement (to be repeated in the release evidence): **the first release requires QC-Link API contract >= 2.5 for full behaviour (permission, expiry, owner, company reporting); below 2.5 the server still starts and reports permission and expiry as unknown.** Posted on #21 and #15 2026-10-26. live and deploy close with the first published release (#15).

- [x] **T4.V** Feature verification — `npm run spec:validate` clean; every FR and NFR traces to a task and a test; functional suite 100% covered with its automation percentage reported; sibling issues `qc-link-backend#601` and `qc-link-frontend#314` cross-linked
  - evidence: T4.V: spec:validate clean; every FR/NFR traces to a task and test; functional suite 100% covered, automation noted in the suite front matter; sibling issues backend#601 and frontend#314 are cross-linked in the spec. AC-10.5's `.env.example` half closed by #29. Verified 2026-10-26 against origin/main: PRs #24 (T1.1-T1.3), #25 (T2.1-T2.3), #26 (T3.1, T3.2), #27 (T4.1), #28 (T4.2, T4.3, phase evidence), #29 (AC-10.5).

---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1 |
| FR-2 | T3.1, T3.2, T4.2 |
| FR-3 | T3.2, T4.2 |
| FR-4 | T2.3 |
| FR-5 | T2.1, T4.2 |
| FR-6 | T2.1, T4.2 |
| FR-7 | T2.2 |
| FR-8 | T1.2, T1.3 |
| FR-9 | T3.1, T4.3 |
| FR-10 | T4.1 |
| NFR-1 | T1.1, T1.3, T2.1, T3.2 |
| NFR-2 | T3.1, T3.V |
| NFR-3 | T3.V, T4.2, T4.3 |

No orphans: every FR and NFR is claimed by a task, and every task cites a requirement.

## Status

Derived from the checkboxes above, never asserted (Principle VIII). As of 2026-10-26: the four
verification tasks (`T1.V`-`T4.V`) are `[x]`. Every implementation task's gates 1-8 are ticked with
evidence **except** `T2.3`'s gate 8 (`[!]`, no write tool exists to drive the guard) and `T4.3`'s `live`,
and every `deploy` gate is `[ ]` by design (closes with the first release, #15). Task-level boxes
for T1.1-T4.3 stay `[ ]` until gate 9 closes. All acceptance criteria are met, including AC-10.5
(#29). Merged work: #24 (T1.x), #25 (T2.x), #26 (T3.x), #27 (T4.1), #28 (T4.2, T4.3, V tasks).

---

## Gate 9 — owner ruling 2026-11-04

**Not pursued.** The owner ruled that this server needs no tagged release, no npm publish and no public repository for Innago:
everyone clones the repo and uses it with the functional-cases repo; publishing is to be reconsidered only if the server is
expanded to other projects. Every `deploy` line above therefore reads `[!] 9 (…)` — a deliberate non-release, **not** a pass.
Principle XII of the constitution still says "published release" and has not been amended.

**Evidence that the install path itself works** (2026-11-04): a fresh `gh repo clone` of `main` (`4fac3f1`) into a directory that
is not any working tree, `npm ci` and `npm run build` (nothing linked globally), then `dist/index.js` driven by a real MCP client
against a running QC-Link 2.22: a **read** token — "connected … with read-only permission", **14 tools, none that write**,
`list_projects` answers; a **read-write** token — "with read-write permission", **21 tools (7 write)**, `list_projects` answers.
Throwaway tokens, revoked afterwards.
