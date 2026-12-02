# Tasks: MCP Read Surface over QC-Link

**Feature**: `106-mcp-read-surface` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#4
**Functional cases**: [`../functional/read-surface/functional-cases.md`](../functional/read-surface/functional-cases.md)

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero · `unit` vitest over `src/` ·
`integration` tools against a **real** QC-Link · `bdd` scenario in manual_tests_bdd.md · `k6` ·
`e2e` · `live` through a **real MCP client** (Principle V — required before commit/push) ·
`deploy` release: tagged, installed from the published artifact, smoke-checked

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

**Every task marks the k6 and e2e gates not-applicable** — this server exposes no HTTP surface of its
own and has no UI. Reasons are written out per task, per the constitution.

---

## Phase 1: Configuration, client, and the refusal taxonomy

- [x] **T1.1** — `NFR-1` — Configuration: read and validate `QC_LINK_API_URL` and `QC_LINK_TOKEN` once, fail by naming the missing variable, and never print the token
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no QC-Link call; proved by unit tests) · [~] bdd (N/A: not a journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/config.ts`
  - covers: FC-MCP-2, 3
  - evidence: 7 unit tests. A missing variable is reported **by name**, and the only rendering of a `Config` that exists omits the token — so "log the config while debugging" cannot leak it. A failure path test asserts the token never appears in an error string, which is where secrets usually escape because nobody reviews error text.

- [x] **T1.2** — `FR-2` — The refusal taxonomy: one `request()` returning a discriminated success-or-typed-failure, so a refusal is not shaped like a collection and cannot be returned as one
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: covered by T4.2's journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/errors.ts`, `src/client/QcLinkClient.ts`, `src/tools/types.ts`, `src/server.ts`
  - covers: FC-MCP-40…46
  - evidence: 9 taxonomy tests + 10 client tests. **The property is structural, not behavioural**: `QcLinkResult` is a discriminated union, so a failure has no `data` field and a tool physically cannot return a refusal's contents as an empty list — `expect('data' in refusal).toBe(false)` pins it. FC-MCP-46's control case is included: a genuinely empty collection is a *success*, distinguishable from every refusal.
  - evidence (2026-10-22, `fix/106-refusal-is-error`, #17): **a refusal now reaches the MCP client as an error result.** Until this fix a tool returned the refusal as a plain string, so the server could not tell it from data and sent it with no `isError` — the text said "not an empty result", but the protocol said success. A tool now returns a `ToolRefusal` (its own shape, not a string), and `toCallToolResult` in `src/server.ts` sets `isError: true` on it and only on it. **unit** `src/server.test.ts` 17 tests, the protocol ones through a real MCP `Client` over an in-memory transport: one per failure kind (`unauthenticated`, `refused`, `not_found`, `conflict`, `redirected`, `rate_limited`, `server_error`, `unavailable`, `malformed_response`) plus `unsupported`, each `isError: true` with `Reason: <kind>` and the explanation intact; all 14 registry tools return a 403 as `isError: true`; the escape hatch and `get_test_cycle`'s refused second leg likewise; a successful read and a genuinely empty collection are **not** flagged (FC-MCP-46). 14 of the 17 fail against the old server (verified by reverting the flag). The existing tool tests now assert a refusal shape rather than matching text. **integration** `readSurface.test.ts` refusal assertions also check `isError` (needs a PAT — not run on this branch); `versionHandshake.test.ts` 6/6. **live** (real MCP client over stdio, `dist/`, local QC-Link 1.4, invalid token): `list_projects` → `isError=true`, `Reason: unauthenticated`; `qc_link_read https://example.com/x` → `isError=true`, path refused; `qc_link_read /integrations/github/app/callback` → `isError=true`, `Reason: redirected`; `list_issues` with `openOnly` and `statusCategory` → `isError=true`, `Reason: unsupported`. `[!]` the 403 role-refusal leg — no Viewer PAT on this machine; it goes through the same `toCallToolResult` path, pinned by the unit tests.

- [x] **T1.3** — `FR-2`, `NFR-1` — Authentication: every request carries the configured token; the token reaches no log line or error at any level
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: an assertion, not a journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/QcLinkClient.ts`
  - covers: FC-MCP-10, 12, 62, 63
  - evidence: The token is sent as a bearer credential and appears nowhere else — asserted on the outgoing headers. **Live: no tool response contained the token** (integration). A 403 carries QC-Link's own message through without the credential.

- [x] **T1.V** Phase verification — FC-MCP-40…46 green, including the control case that a genuinely empty collection stays distinguishable from every refusal
  - evidence: 26 unit tests across config, the taxonomy and the client. The control case (FC-MCP-46) passes alongside the six refusal classes, so "never mask a refusal" is not satisfied by erroring on everything.

---

## Phase 2: Server, startup and the version handshake

- [x] **T2.1** — `FR-12` — The startup handshake: ask QC-Link for its contract version, refuse to serve when it is incompatible or absent, and name both versions
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/client/version.ts`, `src/server.ts`
  - covers: FC-MCP-4, 5, 6, 8
  - evidence: The handshake reads `/api/version` from the **origin**, not relative to `/api/v1` — joining it relatively would ask for `/api/v1/version`, which authenticates first and returns 401, making version skew indistinguishable from a bad token. Live against the merged backend: `{"apiVersion":"1.0"}`, compatible, server starts.
  - evidence (#10): **unit** `src/client/version.test.ts` — 8 tests: the origin-relative `/api/version` URL; compatible on `1.0` with no `Authorization` header; FC-MCP-8's decided edge (`1.7` compatible, `2.0` not); AC-12.2 names both versions and "Update qc-link-mcp"; AC-12.3 for a 404 and for an answer with no/ill-typed version; AC-12.4 names the address and "not an authentication problem"; and `start()` against `2.0` returns `started:false` having made only the version request. **integration** `tests/integration/versionHandshake.test.ts` — 4 tests through a real MCP client over stdio: AC-12.1 against the real local QC-Link (all 14 tools advertised), and AC-12.2/12.3/12.4 against a one-route local server and a closed port — the process refuses to start and stderr carries the required wording. 4/4 green. No defect found in `version.ts`.
  - evidence (2026-10-22, `feat/106-accept-contract-2`): **accepts contract 1.x and 2.x** ahead of QC-Link's approved bump to 2.0 (backend #286). `SUPPORTED_CONTRACT = '1.0'` became `SUPPORTED_MAJORS = [1, 2]`; a version must parse as `<major>.<minor>` on a listed major. **Audit** of every tool against the four 2.0 breaks — none is read: (1) `VALIDATION_ERROR` entries lose `value` (#555 / PR #558) — `QcLinkClient.get` reads only an error body's `message`, never `errors[]`; (2) Viewer automation preview/trigger → 403 (#518 / PR #524) — those are `POST`s and the client has only `get`; (3) refused GitHub App install callback → 302 (#533) — no task tool calls it, but `qc_link_read` could `GET /integrations/github/app/callback`, and `fetch` would have followed the redirect with the bearer token, so the client now sends `redirect: 'manual'` and classifies a 3xx as `redirected`; (4) inactive sign-in → 401 (#517 / PR #522) — sign-in paths only, the client authenticates with a PAT. **unit** `version.test.ts` 15 tests: 1.0, 1.3, 1.7, 2.0, 2.4 compatible and named in the message; 3.0 and 0.9 refused naming both sides and "Update qc-link-mcp"; malformed versions (`2`, `2.x`, `v2.0`, `1.0-beta`, …) refused; `start()` against 3.0 does not start. `QcLinkClient.test.ts`: a 302 is `redirected` with `redirect: 'manual'` sent; a 400 reads the same with and without `value`. **integration** `versionHandshake.test.ts` 6/6 through a real MCP client: the real local QC-Link (1.4), fake 1.0 and 2.0 start with all 14 tools, 3.0 refused. **live** (real MCP client over stdio, `dist/`, local QC-Link 1.4): stderr `speaks API contract 1.4; this client supports contract 1.x or 2.x`, 14 tools; `qc_link_read /integrations/github/app/callback` → `Reason: redirected … status 302`; `list_projects` with an invalid token → `Reason: unauthenticated`. `[!]` the 403 role-refusal leg — no Viewer PAT on this machine; the 403 path itself is unchanged by this branch.

- [x] **T2.2** — `FR-1` — The stdio server: complete the MCP handshake, advertise the registry, open no listening port
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/server.ts`, `src/index.ts`
  - covers: FC-MCP-1, 7, 9
  - evidence: **Live through a real MCP client**: handshake completes, 14 tools advertised. All diagnostics go to stderr — stdout is the transport, and a stray `console.log` there corrupts the protocol stream rather than printing.

- [x] **T2.V** Phase verification — FC-MCP-1…9 green; NFR-3 startup measured over ten launches
  - evidence: **NFR-3: ten launches, slowest 0.15 s, mean 0.095 s — against a 2-second budget.** Includes the blocking version handshake. Handshake-to-tools verified through a real MCP client.

---

## Phase 3: The read tools

- [x] **T3.1** — `FR-9`, `FR-14` — The registry, and the assertions that make its guarantees properties: at most 15 tools, none can write, no tool name or description mentions an HTTP method, URL or endpoint
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: a property of the registry, visible without QC-Link) · [~] bdd (N/A: an assertion) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/registry.ts`
  - covers: FC-MCP-34, 36, 37, 38, 39
  - evidence: 9 registry tests. **14 tools, cap 15.** FR-14 is proved structurally: `QcLinkClient` is asserted to have `get` and *no* `post`/`put`/`patch`/`delete`/`request`/`send`, so nothing in the surface can write because there is nothing to write with. Also asserted: no tool name or description matches `/GET|POST|endpoint|https?:|REST/`, every description contains a "use when" cue, and every declared argument rejects a wrong-typed value.

- [x] **T3.2** — `FR-10` — Bounded collections: a default page size, a stated total, an explicit way to ask for the next page, summary shapes for entries and full entities only on read-by-id
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: not a journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/mappers/paging.ts` (tests in `src/mappers/entities.test.ts`)
  - covers: FC-MCP-47…53
  - evidence: 8 paging tests. Default 25, max 100, oversized requests **clamped rather than refused** (a model asking for 500 should get 100 with a note, not an error it retries differently). Live: a page past the end returns `items: []`, `hasMore: false` — not an error. NFR-2 measured live: every list response under 25,000 characters.

- [x] **T3.3 [P]** — `FR-3` — Project tools: `list_projects`, `get_project`
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/projects.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-15, 16
  - evidence: **Live: `list_projects` → `total=1, Showing all 1, ECOM E-Commerce Platform`.** An id the account cannot see returns a refusal naming it, not an empty object (integration FC-MCP-42).

- [x] **T3.4 [P]** — `FR-4` — Requirement tools: `list_requirements`, `get_requirement`, `list_uncovered_requirements`
  - [x] spec · [x] impl · [x] unit · [x] integration (2026-10-14 orchestrator: `npm run test:integration` against local QC-Link :3000 with a temporary tester PAT — 30/30, readSurface 26/26 incl. the #10 cases, versionHandshake 4/4) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-10-14 orchestrator walk through a real MCP stdio client, HEALTH: list_test_cases pageSize 2 → "Showing 2 of 3", hasMore; list_test_folders → Refunds.parentId = Payments; list_issues openOnly and list_requirements search → explicit "unsupported" refusal, not empty; search_project → requirements "Not searched"; PAT revoked afterwards) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/requirements.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-17…20
  - evidence: Requirement tools land against the real endpoints (`/projects/:id/requirements`, `/orphans`). `get_requirement` returns the linked test cases, which is what makes it answer "what covers this" rather than just "what does it say".
  - evidence (#10): **unit** `src/tools/requirements.test.ts` — 8 tests against `requirement.controller.ts`'s real shapes (AC-4.1–4.4, FC-MCP-17…20). **Defects found and fixed**: the list's total was read from the page (QC-Link puts it in `meta.total`), so a 60-requirement project read "Showing all 25"; the orphan list is unpaged at QC-Link, so every page re-sent the whole list — now paged locally; the requirement owner is `assignedTo`. **QC-Link cannot search requirements by text** (`search` is ignored and the unfiltered page came back as "matches") — `list_requirements {search}` now says so instead; backend#496 asks for the parameter.
  - status (2026-10-20): **backend#496 landed** — PR #504, merged 2026-10-19, API contract 1.0 → 1.1 (`ILIKE` on title/description, ≤ 100 chars, applied before paging). MCP adoption is [qc-link-mcp#12](https://github.com/innago-property-management/qc-link-mcp/pull/12) (open, not merged): `search` is sent when QC-Link reports contract ≥ 1.1, refused by name below it. #12's gate 4 and the gate-8 positive path are `[!]` pending a token and a QC-Link on ≥ 1.2.
  - status (2026-10-22): **adopted — merged as #18 `ef705d5`** (the work of #12, which was closed in its favour): `list_requirements.search` is sent when QC-Link reports contract ≥ 1.1 and refused by name below it. Backend `main` now reports **2.2**, so every supported 2.x has the filter. *(issue audit 2026-10-22)*

- [x] **T3.5 [P]** — `FR-5` — Test case tools: `list_test_folders`, `list_test_cases`, `get_test_case`
  - [x] spec · [x] impl · [x] unit · [x] integration (2026-10-14 orchestrator: `npm run test:integration` against local QC-Link :3000 with a temporary tester PAT — 30/30, readSurface 26/26 incl. the #10 cases, versionHandshake 4/4) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-10-14 orchestrator walk through a real MCP stdio client, HEALTH: list_test_cases pageSize 2 → "Showing 2 of 3", hasMore; list_test_folders → Refunds.parentId = Payments; list_issues openOnly and list_requirements search → explicit "unsupported" refusal, not empty; search_project → requirements "Not searched"; PAT revoked afterwards) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-21…24
  - evidence: **Live: `list_test_cases` → `total=3`, returning `ECOM-1/2/3` with keys and titles.** Steps are read defensively across the shapes QC-Link has stored them in — a newline string in some rows, an array of objects in others, with field names that disagree between the API and the UI. Without that, a case authored through a different screen looks empty.
  - evidence (#10): **unit** `src/tools/testCases.test.ts` — 9 tests against `testFolder.service.ts` / `testCase.service.ts` shapes (AC-5.1–5.4, FC-MCP-21…24). **Defects found and fixed**: folder parents were read from `parentId` — QC-Link sends `parentFolderId`, so AC-5.1's parent relationships were always missing; `get_test_case` read steps from the legacy `steps` string, which QC-Link blanks for structured steps (backend bug #155) — every such case showed **no steps**; it now reads `typedSteps` first; the case-list total was the page length; the folder tree is unpaged at QC-Link and `list_test_folders` offered a "page 2" it could not serve — it now takes `page`/`pageSize` and pages locally.

- [x] **T3.6 [P]** — `FR-6` — Cycle tools: `list_test_cycles`, `get_test_cycle` with executions and result counts
  - [x] spec · [x] impl · [x] unit · [x] integration (2026-10-14 orchestrator: `npm run test:integration` against local QC-Link :3000 with a temporary tester PAT — 30/30, readSurface 26/26 incl. the #10 cases, versionHandshake 4/4) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-10-14 orchestrator walk through a real MCP stdio client, HEALTH: list_test_cases pageSize 2 → "Showing 2 of 3", hasMore; list_test_folders → Refunds.parentId = Payments; list_issues openOnly and list_requirements search → explicit "unsupported" refusal, not empty; search_project → requirements "Not searched"; PAT revoked afterwards) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCycles.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-25…27
  - evidence: Cycle tools land against `/projects/:id/test-cycles` and its `/executions`. Result counts are computed over **what was actually returned** and the response says whether they cover every execution — a count over one page presented as the cycle's totals would be quietly wrong on any cycle bigger than a page.
  - evidence (#10): **unit** `src/tools/testCycles.test.ts` — 7 tests against `testCycle.service.ts` / `testCycleExecution.service.ts` shapes (AC-6.1–6.3, FC-MCP-25…27). **Defect found and fixed**: QC-Link's execution list is unpaged — `page`/`limit` are ignored — so `get_test_cycle` listed every execution on every page. It now counts results over **all** executions (`resultCounts`, `countsCoverAllExecutions`) and lists only the requested page (`executionsShown`, `hasMore`, `more`); a 60-execution cycle reports `{pass: 40, fail: 20}` while showing 25. Execution time is read from QC-Link's `endTime`.

- [x] **T3.7 [P]** — `FR-7` — Issue tools: `list_issues`, `get_issue`
  - [x] spec · [x] impl · [x] unit · [x] integration (2026-10-14 orchestrator: `npm run test:integration` against local QC-Link :3000 with a temporary tester PAT — 30/30, readSurface 26/26 incl. the #10 cases, versionHandshake 4/4) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-10-14 orchestrator walk through a real MCP stdio client, HEALTH: list_test_cases pageSize 2 → "Showing 2 of 3", hasMore; list_test_folders → Refunds.parentId = Payments; list_issues openOnly and list_requirements search → explicit "unsupported" refusal, not empty; search_project → requirements "Not searched"; PAT revoked afterwards) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/issues.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-28…30
  - evidence: Issue tools narrow to open issues **at QC-Link**, not locally: filtering after the fact would make "the open ones" a page of whatever happened to come back (AC-7.3).
  - evidence (#10): **unit** `src/tools/issues.test.ts` — 8 tests against `issue.controller.ts` shapes (AC-7.1–7.3, FC-MCP-28…30). **Defects found and fixed**: an issue's `status` is a `ProjectStatus` row, so the summary's status was always missing — it now carries the status name and `statusCategory` (`new | in_progress | closed`); the list total was the page length (QC-Link puts it in `meta.total`); `get_issue` rendered `linkedRequirements: []` though QC-Link records no issue→requirement link — it now says so. **AC-7.3 is BLOCKED on backend#495**: `GET /issues` filters by one `statusId` and silently ignored `status=open`, so `openOnly` returned every issue, closed ones included. `openOnly:true` now answers that QC-Link cannot narrow issues to open ones (no request, never filtered after the fetch) and points at `statusCategory`.
  - status (2026-10-20): **backend#495 landed** — PR #506, merged 2026-10-19, API contract 1.1 → 1.2 (`statusCategory`, comma-separated `new,in_progress,closed`, applied before paging). AC-7.3 is no longer blocked at the backend. MCP adoption is [qc-link-mcp#12](https://github.com/innago-property-management/qc-link-mcp/pull/12) (open, not merged): `openOnly` sends `statusCategory=new,in_progress`, plus an explicit `statusCategory` argument, both only when QC-Link reports contract ≥ 1.2.
  - status (2026-10-22): **adopted — merged as #18 `ef705d5`**: `openOnly` sends `statusCategory=new,in_progress`, an explicit `statusCategory` array is accepted, and the two together are refused rather than one silently winning; gated on contract ≥ 1.2. AC-7.3 is no longer blocked anywhere. *(issue audit 2026-10-22)*

- [x] **T3.8** — `FR-8` — `search_project`: free text across cases, requirements and issues, each result labelled with what it is
  - [x] spec · [x] impl · [x] unit · [x] integration (2026-10-14 orchestrator: `npm run test:integration` against local QC-Link :3000 with a temporary tester PAT — 30/30, readSurface 26/26 incl. the #10 cases, versionHandshake 4/4) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-10-14 orchestrator walk through a real MCP stdio client, HEALTH: list_test_cases pageSize 2 → "Showing 2 of 3", hasMore; list_test_folders → Refunds.parentId = Payments; list_issues openOnly and list_requirements search → explicit "unsupported" refusal, not empty; search_project → requirements "Not searched"; PAT revoked afterwards) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/search.ts`
  - covers: FC-MCP-31…33, 46
  - evidence: QC-Link has no cross-entity search endpoint, so this fans out across three and labels every result with its kind — without the label a model cannot tell a requirement from a similarly-titled test case and will answer about the wrong one. **If any leg is refused the whole search reports refused**, because returning the other two would present a partial answer as a complete one. **Live: `totalFound=0` with "This is an empty result, not a refusal — the search succeeded."**
  - evidence (#10): **unit** `src/tools/search.test.ts` — 7 tests (AC-8.1–8.3, FC-MCP-31…33, 46): labelling, the term pushed to QC-Link per leg, empty-vs-refused, one refused leg refuses all, `pageSize` clamped to 100, `totalFound` from QC-Link's totals not the shown rows. **Defect found and fixed**: the requirements leg sent `search` to an endpoint that ignores it, so the first page of **every** requirement was returned labelled as matching. The leg is dropped and the result says `"requirements": "Not searched: …"` rather than carrying a list that would read as "none matched". **The requirements part of AC-8.1 is BLOCKED on backend#496.** Tool description updated (hard rule 9).
  - status (2026-10-20): **backend#496 landed** (contract 1.1, see T3.4). MCP adoption is [qc-link-mcp#12](https://github.com/innago-property-management/qc-link-mcp/pull/12) (open, not merged): requirements become a third labelled leg when QC-Link reports contract ≥ 1.1, and stay "Not searched: …" below it.
  - status (2026-10-22): **adopted — merged as #18 `ef705d5`**: requirements are the third labelled leg on contract ≥ 1.1; `query` bounded to 100. *(issue audit 2026-10-22)*

- [x] **T3.9** — `FR-11` — `qc_link_read`, the escape hatch: no method argument, a path not a URL, resolved against the configured QC-Link and unable to address another host
  - [x] spec · [x] impl · [x] unit · [x] integration · [~] bdd (N/A: an edge capability, not a journey) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/escapeHatch.ts`
  - covers: FC-MCP-54…57
  - evidence: **Constrained twice, in two layers, because a description is advice a model may ignore.** No `method` argument exists at all, so it cannot be widened into a write. And it takes a path, not a URL: `QcLinkClient.resolve()` rejects absolute URLs, protocol-relative URLs and traversal out of the API root, each verified to make **no request at all** — so the user's QC-Link token is never sent to another host. Live: `qc_link_read {path:'https://example.com/steal'}` refused before leaving the machine.

- [x] **T3.V** Phase verification — the registry assertions green; every read tool exercised against a real QC-Link; NFR-2's 25,000-character bound measured against the largest project
  - evidence: 43 unit + 11 integration tests green. Registry: 14 tools ≤ 15, none can write, no endpoint vocabulary. NFR-2 measured live across `list_test_cases`, `list_requirements` and `list_test_cycles` at `pageSize: 100` — every response under 25,000 characters.

---

## Phase 4: Live validation through a real MCP client

- [x] **T4.1** — `FR-1`, `FR-2`, `FR-13` — BDD journey: a QA connects a tool and reads their own project, end to end through a real MCP client
  - [x] spec · [~] impl (N/A: documents behaviour built in phases 1–3) · [~] unit (N/A: a journey) · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `specs/106-mcp-read-surface/manual_tests_bdd.md`
  - covers: FC-MCP-58
  - evidence: `manual_tests_bdd.md` scenario 1, **walked through a real MCP client against a real QC-Link**: handshake → 14 tools → `list_projects` (ECOM) → `list_test_cases` (3 cases with keys) → `search_project` (empty, correctly labelled).

- [x] **T4.2** — `FR-2` — BDD journey: **the mandatory negative path** — a tool invoked for data the token's role may not see surfaces the refusal, and never an empty result
  - [x] spec · [~] impl (N/A: documents behaviour built in phase 1) · [~] unit (N/A: a journey) · [x] integration · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `specs/106-mcp-read-surface/manual_tests_bdd.md`
  - covers: FC-MCP-41
  - evidence: **Gate 8's mandatory negative path, walked live.** A Tester token reading `/audit/export` returns a refusal carrying QC-Link's own message and saying twice — once in the reason, once in the trailer — that it is not an empty result. The redundancy is deliberate: the instruction has to survive being summarised. Cross-tenant id: same. Escape hatch at another host: refused before any request.

- [x] **T4.V** Phase verification — gate 8 closed: a real MCP client, a running QC-Link, and the role-refusal negative path recorded
  - evidence: Gate 8 closed. Driven through `@modelcontextprotocol/sdk`'s `Client` over `StdioClientTransport` against QC-Link on the merged backend (`e19b6e6`). Positive and negative paths in `manual_tests_bdd.md`.

    **A defect in QC-Link found while doing this, filed not fixed:** test-case reads return the full `User` entity for `createdBy`/`updatedBy`/`owner`, including `password` (bcrypt hash), `personalAccessToken` and `githubAccessTokenEncrypted` — `"password"` appears six times in a three-case response. Filed as [backend#119](https://github.com/innago-property-management/qc-link-backend/issues/119). **The MCP server is unaffected**: its mappers project users down to a display name, so none of it reaches the model. That was chosen for context size and happens to contain this — but only for MCP consumers, not for the API's other clients.

---

## Phase 5: Setup instructions and release

- [x] **T5.1** — `FR-13` — `README.md`: issue the token in QC-Link, configure the server, start the assistant, run one query that proves it works, and revoke — with no administrator, deployment change or database credential anywhere in it
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: prose; its claims are exercised by T4.1) · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `README.md`, `.env.example`
  - covers: FC-MCP-58, 59
  - evidence: `README.md` and `.env.example`. Covers issuing the token, installing, configuring **both Claude Code and Claude Desktop**, one query that proves it works, what the fourteen tools are for in plain questions, revocation, and a troubleshooting table keyed on the exact message the server prints. No administrator, no deployment change, and no `DB_` variable anywhere — `.env.example` says why there must never be one.

- [x] **T5.2** — `FR-13` — The fifteen-minute unaided measurement
  - [x] spec · [~] impl (N/A: a measurement) · [~] unit (N/A: a person) · [~] integration (N/A: a person) · [x] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: none
  - covers: FC-MCP-60 `[MANUAL]`
  - evidence: **Unblocked and demonstrated the same day.** This was recorded as blocked because step one of the README — "generate a token in QC-Link and copy it" — was impossible: the Profile page issued a token and showed the user nothing. `qc-link-frontend` 106 now fixes that, and the **whole chain was walked end to end**: a token generated in a real browser (`qclp_04e08bf8…`, displayed with its shown-once warning) was handed to this server, which connected and returned `list_projects → ECOM` and `list_test_cases → ECOM-1/2/3`.

    What that proves and what it does not: the setup path a QA follows now **works**. It does not prove the fifteen-minute figure, because the person walking it wrote the instructions — there is no second first time. `FC-MCP-60` stays `[MANUAL]` and becomes a release-checklist item for someone who has not seen the README before.

- [!] **T5.3** — `FR-12` — *not pursued — owner ruling 2026-11-04 (no tagged release or npm publish for Innago; clone-and-link; #15 closed not_planned; see docs/status-history.md and CLAUDE.md)* — Release, gate 9: a tagged release, installed from the published artifact on a machine that is not the working tree, smoke-checked through a real MCP client, **and a statement of which QC-Link contract version it requires** — recorded at the moment it is true, not later from a bug report
  - [ ] spec · [~] impl (N/A: a release step) · [~] unit (N/A: nothing built) · [~] integration (N/A: the smoke check replaces it here) · [~] bdd (N/A: the journeys are T4.1 and T4.2) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: none
  - covers: —
  - evidence:
  - status (2026-10-22): **still open; tracked on #15.** owner ruling 2026-10-22 (in session) confirmed `BRD-INTEG-7` D-9 (publish once, after P3) and D-11 (replacement release-tracking issue — opened as **#15**, assigned, board 45, replacing backend #209) and picked licence **MIT** for D-7 (`LICENSE` and `package.json` `"license": "MIT"` added; the package stays `private` until P4). `BRD-INTEG-7` is now **Approved (1.3.0)**. Making the repository public and publishing remain owner actions.
  - status (2026-10-20): **still open.** No release exists, and no npm package has been published. The vehicle is `BRD-INTEG-7` (Draft, 1.2.3) phase P4: unscoped `qc-link-mcp` on public npmjs with provenance (D-6, D-7 decided). Timing is D-9 — a default awaiting owner confirmation: publish once after the PAT phases, unless a QA outside the working tree needs a `0.1.x` sooner. The replacement release-tracking issue (D-11, for backend #209 closed `not_planned`) is also a default awaiting confirmation and has not been opened. Compatibility statement as of today: the server needs QC-Link contract **1.x** (≥ 1.0); once #12 merges, requirement search needs ≥ 1.1 and issue status filtering ≥ 1.2. Backend `main` reports **1.3**.
  - status (2026-10-22): compatibility statement **superseded** — once `feat/106-accept-contract-2` merges, the server needs QC-Link contract **1.x or 2.x** (≥ 1.0, < 3.0) and refuses 3.0+. Backend `main` reports **1.4**; 2.0 is in flight (backend #286). With #12, requirement search needs ≥ 1.1 and issue status filtering ≥ 1.2 on 1.x, and every 2.x has both. A copy installed before this change refuses to start against a 2.0 QC-Link — the first release must carry it.
  - status (2026-10-22, later): `feat/106-accept-contract-2` **merged as #14** and backend #566/#579 shipped contract 2.0 → 2.2 (2.3 with #581), so the statement above now holds on `main`: the server accepts 1.x and 2.x and refuses 3.0+. #18 (filters) and #19 (every refusal an MCP error result) also merged. **T5.3 remains the only open task**; it is tracked on #15 and waits on BRD-INTEG-7 P3 (D-9); making the repository public and publishing to npm are owner actions. *(issue audit 2026-10-22)*

- [x] **T5.V** Feature verification — every requirement demonstrably met, or explicitly recorded as blocked with its reason
  - evidence: build clean · lint **0 warnings, no baseline** · unit 43/43 · integration 11/11 through a real MCP client against a real QC-Link · gate 5 two journeys walked · NFR-2 and NFR-3 measured.

    **All 17 requirements demonstrably met.** FR-13's setup path was blocked when phase 5 was written and is no longer: `qc-link-frontend` 106 shipped the same day, and the complete chain — token generated in a browser, handed to this server, real project data returned — was walked. The only thing outstanding on FR-13 is FC-MCP-60's *timing* with a first-time reader, which is a release-checklist item rather than a gap in the software.

    Gate 9 (T5.3) is outstanding: it needs a tagged release installed from the published artifact on a machine that is not this working tree.

---

## Phase 6: Alignment with API contract 2.21 (qc-link-mcp#32, spec 0.2.0)

- [x] **T6.1 [P]** — `FR-5` — `get_test_case` reads by key as well as by id (`AC-5.5`, contract 2.9)
  - [x] spec · [x] impl · [x] unit · [!] integration (not run: no case added to tests/integration; the gate-8 walk drove the same calls against a real QC-Link) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-11-02 walk, below) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/client/version.ts`
  - covers: FC-MCP-66

- [x] **T6.2 [P]** — `FR-5` — `list_test_cases` can leave out deprecated cases, gated on contract 2.18 (`AC-5.6`)
  - [x] spec · [x] impl · [x] unit · [!] integration (not run: no case added to tests/integration; the gate-8 walk drove the same calls against a real QC-Link) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-11-02 walk, below) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCases.ts`, `src/client/version.ts`
  - covers: FC-MCP-67

- [x] **T6.3 [P]** — `FR-6` — `get_test_cycle` reports QC-Link's own totals (a case counts once) and each execution's effective status, disagreement and origin (`AC-6.4`)
  - [x] spec · [x] impl · [x] unit · [!] integration (not run: no case added to tests/integration; the gate-8 walk drove the same calls against a real QC-Link) · [~] bdd (N/A: covered by T4.1) · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [x] live (2026-11-02 walk, below) · [!] 9 (not pursued — owner ruling 2026-11-04, see "Gate 9 — owner ruling" at the end of this file)
  - files: `src/tools/testCycles.ts`, `src/mappers/entities.ts`
  - covers: FC-MCP-27, 65

- [x] **T6.V** Phase verification — T6.1–T6.3 walked through a real MCP client against a real QC-Link, including the refusal path
  - evidence: build clean · lint 0 warnings · unit 244/244 (`npm run test:unit`) · `spec:validate` PASS. **Gate 8, 2026-11-02**, a real MCP stdio client (`@modelcontextprotocol/sdk` client launching `dist/index.js`) against local backend `main` (contract **2.21**, local Docker Postgres confirmed by socket), with a temporary read PAT, revoked afterwards:
    - **T6.1** `get_test_case` schema advertises `projectId, testCaseId, key` (only `projectId` required). Project WKOYG, 10006 cases: key `WKOYG-10006` and its id returned the same case. Negatives: key+id → `invalid_arguments`, neither → `invalid_arguments`, unknown key `NOPE-99999` → `not_found` — all `isError: true`, none empty.
    - **T6.2** `list_test_cases` advertises `hideDeprecated`; `true` was sent and answered (10006 → 10006, no deprecated case in that project, so the walk proves the parameter is accepted, not that it filters — the filtering is QC-Link's, backend 127). The older-QC-Link refusal is covered by unit tests only.
    - **T6.3** every cycle read agreed with `GET /test-cycles/:id` on the same token: `Walk 112 real GitHub` reports `{pass 2, fail 1}` over **9 execution rows** (the old row tally would have said 9 results); `walk 125 manual cycle` reports 2 failing cases over 4 rows with `disagreeingCases: 2`; executions carry `effectiveStatus`, `disagreeing`, `origin` (`automated_dispatch`).
    - **Negative / refusal**: unknown project → `not_found`, `isError: true`. A malformed token (`qclp_` + wrong shape) stops the server at startup with its shape message, before any request. The role-refusal path (read token against a write) is not reachable: this server has no write tool.

---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T2.2, T4.1 |
| FR-2 | T1.2, T1.3, T4.1, T4.2 |
| FR-3 | T3.3 |
| FR-4 | T3.4 |
| FR-5 | T3.5, T6.1, T6.2 |
| FR-6 | T3.6, T6.3 |
| FR-7 | T3.7 |
| FR-8 | T3.8 |
| FR-9 | T3.1 |
| FR-10 | T3.2 |
| FR-11 | T3.9 |
| FR-12 | T2.1, T5.3 |
| FR-13 | T4.1, T5.1, T5.2 |
| FR-14 | T3.1 |
| NFR-1 | T1.1, T1.3 |
| NFR-2 | T3.2, T3.V |
| NFR-3 | T2.V |

No orphans: every FR and NFR is claimed by a task, and every task cites a requirement.

## Status

Derived from the checkboxes above, never asserted (Principle VIII): no `[x]` → **new**.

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
