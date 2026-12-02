# Implementation Plan: MCP Read Surface over QC-Link

**Feature**: `106-mcp-read-surface` · **Spec**: [spec.md](./spec.md) — `Approved`, v0.1.0
**Branch**: `feat/106-mcp-read-surface` · **Issue**: innago-property-management/qc-link-mcp#4
**Functional cases**: [`../functional/read-surface/functional-cases.md`](../functional/read-surface/functional-cases.md) — 64 cases

## Constitution check

- [x] Spec is `Approved`, every FR has a mechanically checkable AC — 14 FR / 3 NFR, 46 ACs
- [x] **No database access** — no `pg`, no `typeorm`, no connection string, in source or tests. The
      only configuration is `QC_LINK_API_URL` and `QC_LINK_TOKEN`
- [x] Access is exactly the authenticated user's access — the server enforces nothing and inherits
      everything (spec §10)
- [x] Never mask a refusal — designed in at the client boundary, not left to each tool (see below)
- [x] No `any`; tool arguments validated at the boundary with zod
- [x] Gate applicability decided per task, reasons for every `[~]`
- [x] No import from a peer repo — this server talks HTTP like any other client

No complexity-tracking entries.

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | `qc-link-mcp` only. Depends on `qc-link-backend` 106, **merged** to main 2026-09-17 (`e19b6e6`) |
| New dependencies | **None.** `@modelcontextprotocol/sdk` and `zod` are already declared; HTTP uses the runtime's own `fetch` (Node ≥20) |
| Migration | N/A — this repo owns no data and touches no database |
| Feature flag | None. The server is inert until someone configures and launches it |
| Rollback | Uninstall, or run the previous release. There is no deployment to revert |

**The dependency is now satisfied.** Both things this feature was blocked on are on `qc-link-backend`
`main`: the personal access token authenticates (`qclp_` prefix, SHA-256 at rest) and
`GET /api/version` answers unauthenticated with a contract version.

**One dependency is not satisfied, and it bounds what can be claimed.** `qc-link-frontend` 106 has
not shipped, so the Profile page issues a token and **shows the user nothing**
([frontend#92](https://github.com/innago-property-management/qc-link-frontend/issues/92)). The
server can be built and tested — a token is obtainable through the API — but **FR-13's fifteen-minute
unaided setup is unreachable until that lands**, because step one of the instructions cannot be
completed. Phase 5 says so rather than pretending otherwise.

## Architecture

Three layers, and they do not blur (CLAUDE.md):

```
MCP client (Claude Code, …)
      │  stdio
      ▼
  server.ts ── registers tools, owns the protocol, owns startup
      │
      ▼
  tools/   declares a zod schema, maps arguments → a client call → a mapped result
      │        knows nothing about HTTP. Never builds a URL.
      ▼
  client/  speaks HTTP to QC-Link. Knows nothing about MCP.
      │        owns auth, paging parameters, and TURNING A REFUSAL INTO A TYPED FAILURE
      ▼
  mappers/ QC-Link's response shape → the shape a model reads well
```

| Path | Holds |
|---|---|
| `src/server.ts` | Protocol wiring and startup: config, version handshake, tool registration |
| `src/config.ts` | The two environment variables, validated once, with the token never printed |
| `src/client/` | `QcLinkClient` — one `request()` that every call goes through |
| `src/client/errors.ts` | The refusal taxonomy. **This file is the feature's safety property** |
| `src/tools/` | One module per tool, plus `registry.ts` |
| `src/mappers/` | Pure functions, API shape → model-facing shape |
| `tests/integration/` | Tools driven against a **real** QC-Link (gate 4) |

### The three decisions that matter

**1. Refusals are typed at the client, once — not handled per tool.**

Hard rule 5 says never mask a refusal, and the failure mode is a `catch` that returns `[]`. The
defence is structural: `QcLinkClient.request()` returns a discriminated result — success, or a
typed failure carrying the status class (`unauthenticated`, `refused`, `not_found`, `conflict`,
`rate_limited`, `unavailable`, `server_error`). **A tool cannot accidentally produce an empty list
from a refusal, because a refusal is not shaped like a collection.** Tools map a failure to an MCP
error result; a tool that ignores it fails to typecheck.

`FC-MCP-40…46` prove it per status class, including the control case: a genuinely empty collection
must remain distinguishable from all of them.

**2. The tool surface is a registry, and the registry is what the tests count.**

FR-9 caps the default surface at 15 tools and FR-14 says none of them may write. Both are asserted
against `registry.ts` itself, not a hand-written list — the backend's parity sweep learned that a
hand-maintained inventory passes while missing the thing added later.

Fourteen tools, task-shaped, leaving room under the cap:

| # | Tool | Task it serves |
|---|---|---|
| 1 | `list_projects` | what can I see |
| 2 | `get_project` | details of one |
| 3 | `search_project` | find something by text when I have no id |
| 4 | `list_requirements` | what is specified here |
| 5 | `get_requirement` | one requirement and what covers it |
| 6 | `list_uncovered_requirements` | where is coverage missing |
| 7 | `list_test_folders` | how is this project organised |
| 8 | `list_test_cases` | what cases exist, filtered, in a folder and below |
| 9 | `get_test_case` | one case with its steps |
| 10 | `list_test_cycles` | what test runs exist |
| 11 | `get_test_cycle` | one cycle, its executions and result counts |
| 12 | `list_issues` | what defects exist |
| 13 | `get_issue` | one defect and what it touches |
| 14 | `qc_link_read` | the escape hatch (FR-11) |

**3. The escape hatch is the most dangerous tool here, and is constrained twice.**

`qc_link_read` exists so an uncovered capability never blocks a user (FR-11). It is also the easiest
way to turn a read surface into a write surface, and a language model is precisely the caller that
will try. Two independent constraints, both asserted (FC-MCP-55, FC-MCP-57):

- it accepts **no method** — it issues `GET`, always, and the method is not an argument;
- it accepts a **path**, never a URL, and the path is resolved against the configured QC-Link. It
  cannot address another host.

## Phases

### Phase 1 — Configuration, client, and the refusal taxonomy
**Goal**: a typed client that reaches QC-Link, authenticates, and turns every refusal into a failure
that cannot be mistaken for emptiness.
**Requirements**: FR-2, NFR-1
**Exit**: FC-MCP-40…46 green; the token appears in no log line.

Nothing above this layer can be trusted until refusals are shaped correctly, so it lands first and
alone.

### Phase 2 — Server, startup and the version handshake
**Goal**: a server that launches over stdio, refuses to serve when it cannot establish compatibility,
and opens no port.
**Requirements**: FR-1, FR-12
**Exit**: FC-MCP-1…9 green; FC-MCP-64 (startup under 2 s) measured.

### Phase 3 — The read tools
**Goal**: the fourteen tools, bounded and mapped.
**Requirements**: FR-3…FR-8, FR-9, FR-10, FR-11, FR-14
**Exit**: FC-MCP-15…39, 47…57 green; the registry assertions (≤15 tools, none writes) green.

### Phase 4 — Live validation through a real MCP client
**Goal**: gate 8, which in this repo means a real client, not a unit test calling a handler.
**Requirements**: all
**Exit**: the mandatory role-refusal negative path demonstrated through a real client (constitution,
gate 8).

### Phase 5 — Setup instructions and release
**Goal**: a QA can connect unaided; the release is cut.
**Requirements**: FR-13
**Exit**: `README.md` covers issue → configure → start → prove, with revocation. **FC-MCP-60's
fifteen-minute measurement is blocked until `qc-link-frontend` 106 ships** and is recorded as blocked
rather than passed.

## Test strategy

| Gate | Approach |
|---|---|
| unit | Mappers (pure), the refusal taxonomy, the registry assertions (tool count, no-write enumeration, no endpoint vocabulary), escape-hatch constraints. No QC-Link needed. Every title cites its `FR-*` |
| integration | Tools against a **real running QC-Link** — the constitution forbids a mocked client here. The refusal cases need QC-Link to actually produce 401/403/404/409, which is why they are integration and not unit |
| bdd | The setup journey and the refusal journey → `manual_tests_bdd.md` |
| k6 | `[~]` **N/A: the MCP server exposes no HTTP surface of its own.** NFR-3's startup measurement is an integration test, not a load test |
| e2e | `[~]` **N/A: qc-link-mcp has no UI surface**, permanently |
| live | Through a real MCP client against a running QC-Link, including a tool invoked with a token whose role may not perform the action — it must **surface the refusal**. A tool that quietly returns an empty result there has failed gate 8 even though nothing threw |
| deploy | Means **release**: a tagged release, installed from the published artifact on a machine that is not the working tree, smoke-checked through a real MCP client, and a statement of which QC-Link contract version it requires |

## Complexity tracking

None.

## Deferred / descoped

| Item | Requirement | Reason | Decided by |
|---|---|---|---|
| Every write tool | — | Spec §2. The read surface proves the authorization-inheritance claim before any mutation exists to get it wrong | User, 2026-09-16 |
| Streamable HTTP transport | — | `BRD-INTEG-2` §7.2 — stdio at launch; nothing may assume a network-reachable server | BRD §7.2 |
| Packaged distribution (npm, auto-update) | FR-13 | Spec §2 — setup is written instructions against a clone. Distribution is `BRD-INTEG-2` §7.1's real problem and deserves its own feature | Spec §2 |
| Response caching | — | Spec TD-7 — a cache outliving a revoked token breaks NFR-1 | Spec TD-7 |
| FC-MCP-60's timed unaided setup | FR-13 / AC-13.4 | Blocked on `qc-link-frontend` 106: a QA cannot obtain the token value at all today | This plan, 2026-09-17 |
