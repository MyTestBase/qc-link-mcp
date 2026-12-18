# qc-link-mcp — Claude Operating Manual

**qc-link-mcp** is the **MCP server over QC-Link** — Acme's Quality Control & Project Management
platform. It lets a QA read test cases, folders, cycles, executions, requirements and issues from
inside an AI assistant, without leaving the editor for a browser. **With a read token it only reads**; with a
**read-write** token it also creates test cycles, publishes manual results, adds or updates test cases
(feature `128-mcp-write-surface`, the first increment of `BRD-INTEG-2.2`), and changes a cycle's status or
duplicates a cycle (feature `129-mcp-cycle-status`). **Nothing deletes except two narrow things**: `delete_shared_step`
(feature `135-shared-steps-sync-gaps`, owner decision D-2, 2026-11-05) — one shared step group per call, exact-name confirmation, refused
by QC-Link while any case uses it — and `unlink_automation` (feature `136-mcp-automation-links`, owner decision D-1, 2026-11-11) — one automation
link of one case per call. No case, folder, cycle, result or requirement is ever deleted.

It exists because a real manual test-case corpus ended up **outside** QC-Link — 39 CI-checked
markdown documents in `example-playwright/docs/manual-test-cases/` — for the simple reason that that
is where an assistant could reach it. This server removes that reason.

This repo runs **Spec-Driven Development** and is **self-governing**: its own contract, specs,
gates, agents and hooks. Nothing here is workspace-relative; a lone clone runs the whole flow.

Stack: Node ≥20 · TypeScript `^5.5` (5.9 locked, ESM) · `@modelcontextprotocol/sdk` `^1.0.4` (1.30
locked) · zod 3 · vitest 3 · ESLint 9 flat config. **No database driver, and there must never be one.**

## Current state (2026-11-11)

The long dated status narrative that used to sit here is archived verbatim in [docs/status-history.md](docs/status-history.md).

- **Tools**: **22 read tools** (the cap, `src/tools/registry.ts`; raised from 21 by feature 151 for `list_cycle_report_shares`, from 17 by feature 144 for `get_execution_history`, `list_test_plans`, `get_test_plan` and `get_milestone_testing`; raised from 16 by feature 136 for `list_automation_links` and from 15 by feature 135 for `get_shared_steps`, 106 AC-9.1 amended;
  later reads go through `qc_link_read`) plus **nineteen write tools** (`src/tools/writeRegistry.ts`, cap 19; feature 150 added `set_cycle_results_by_filter`, feature 151 added `create_cycle_report_share`: a public cycle-report link, create and list only, no revoke and no company opt-in switch), registered only for a read-write token.
  **The delete exceptions, written down:** exactly two write tools delete. `delete_shared_step` (128 AC-6.4 amended; owner D-2) deletes one
  shared step group per call, only when `confirmName` equals the exact name, and QC-Link refuses a group any case uses. `unlink_automation`
  (128 AC-6.4 amended again by 136; owner D-1, 2026-11-11) removes one automation link of one case per call, never a case, repository or run. The write client's
  `delete` accepts only `/projects/{id}/shared-steps/{uuid}` and `/projects/{id}/test-cases/{uuid}/automation-links/{uuid}` and refuses every other path locally,
  so this is a code boundary. Nothing else deletes, ever. (`BRD-INTEG-2` 1.3.2 in the backend repo must record both exceptions — owed, not editable from here.)
- **Built and merged**: `106-mcp-read-surface`, `124-pat-token-handling`, `128-mcp-write-surface`, `129-mcp-cycle-status`,
  `131-mcp-case-sync`, `134-mcp-adopt-132-133` (unit 487; PR #53, 2026-11-05).
- **Install and release**: **superseded 2026-12-02** — the repository is public and the package is published to npm as `qc-link-mcp`
  (`npx -y qc-link-mcp`), instance-agnostic. Cloning and `npm run setup` remain for development. The earlier 2026-11-04 "no npm, no public repo" ruling no longer applies.
- **`BRD-INTEG-2.2` (write) is partly implemented** by 128, 129 and 131. **Not built**: test plans, automation trigger, evidence,
  defect creation, and any delete other than a shared step group.
- **Closed cycles**: the results of a closed cycle can never be changed. This server holds the rule locally (backend 130 enforces it
  in the API since contract 2.22), so it behaves the same against an older QC-Link.
- **Token handling** (124): shape check, `QC_LINK_URL` discovery, token-aware refusals, expiry warning, write guard.
- **Backend 132 and 133** (contract 2.23 / 2.24) are **adopted** by 134: link results, `customPropertiesPatch`, a case's own `issues`,
  native `sourceRepo`/`sourceId` (plus the `source:<id>` label), server-side source-ID and `customProperty[…]` filters, `sync_test_cases`
  through the sync endpoint (≤200 per call, server dry run first, labels preserved unless named), a bounded one-time adoption pass for
  label-only cases, `QC_LINK_SOURCE_REPO`. Each behaviour is gated on the contract; older QC-Link keeps the earlier path. `NEWEST_USED_CONTRACT` was 2.24 at 134 and is **2.25** since 135.
- **Feature 135 (`135-shared-steps-sync-gaps`, qc-link-mcp#56) is built and merged (2026-11-05)**: Phase A (shared steps end to end, no QC-Link version needed: #57, README access-scope section #58) and Phase B (#59, API contract 2.25): five `CONTRACT_FEATURES`
  entries at 2.25 (`caseSyncSharedSteps`, `caseProvenance`, `caseListVersion`, `caseSyncVersionGuard`, `caseSyncFieldDiff`), `{sharedStep}` steps in
  `sync_test_cases`, the six provenance arguments (`sourceDocumentPath`, `area`, `surface`, `declaredStatus`, `rationale`, `blockedBy`) on create/update/sync
  and read back by `get_test_case`, `versionNumber`/`updatedAt`/`updatedBy` and `updatedSince` on `list_test_cases`, per-case `expectedVersionNumber` with
  `version_conflict` rows, and field-level `changes` in the preview. **Every Phase B input is refused by name below 2.25** (no request sent); calls using none
  behave as before. `NEWEST_USED_CONTRACT` 2.25. Walked live on 2026-11-05 (26 checks through the SDK client, incl. a 2.24 proxy).
- **API contract level (2026-11-11)**: the backend and dev serve contract **2.26** (backend #745, the per-repository automation access token — additive; every repository response gains an `accessToken` field). This client supports 1.x or 2.x, so it connects (verified 2026-11-11 with `checkContractVersion` against `https://api.your-qc-link.example.com`: compatible, `serverVersion` 2.26). It uses contract features up to 2.25 (`NEWEST_USED_CONTRACT` 2.25); nothing in 2.26 is used — the link tools read only a repository's `slug`, so the new field is ignored — and adopting 2.26 is not needed.
- **Spec 129 amendment 0.5.0 (qc-link-mcp#60, in flight)** adopts backend 130 / contract 2.22: `excludeClosed` on `list_test_cycles` (refused by name below 2.22),
  and `CYCLE_CLOSED` / `CYCLE_AUTOMATION_IN_PROGRESS` 409s said in words. No new tool.
- **Feature `136-mcp-automation-links` (qc-link-mcp#62, PR #63 `1578c297`, paired frontend 136, qc-link-frontend#395/#396) — `Implemented` 0.2.2, merged 2026-11-11 (owner D-1..D-3 as recommended); `BRD-INTEG-2` 1.5.0 recorded in backend #747. The live walk through a real MCP client is waived by the owner and owed in qc-link-mcp#64 (every `live` gate is `[!]`); a functional case suite is also owed; gate 9 not pursued; unit 770:** `list_automation_links` (the 17th read tool),
  `link_automation`, `unlink_automation`, `verify_automation_links`, and `automationLinks: [{repo, caseId}]` on `create_test_case`, `update_test_case` and each case of `sync_test_cases`
  (applied after the case is written; links only added; a link that cannot be made never fails the case). The id must be `TC-<AREA>-NNNN` (four digits). **Status vs links is WARN ONLY** (owner ruling 2026-11-11): the server never sets `automationStatus` from a link nor a link from a status. No backend change, no new contract version (T-1); coverage and gaps are read through `qc_link_read`.
- **Feature `137-automation-case-id-shapes` merged 2026-11-12 (#67, PR #68), `Implemented` 0.1.1:** the automation tools accept capital area segments, a 2–4 digit number and an optional letter (`MC-AT-07`) on QC-Link API contract 2.27 or newer, and keep the four-digit rule on older servers; `NEWEST_USED_CONTRACT` is 2.27; unit 813. Pairs with backend 137 / frontend 137.
- **Feature `138-mcp-adoption-uses-missing-filter` (qc-link-mcp#70; pairs with backend 138, #754 / PR #755, contract 2.28) — `Implemented` 0.1.1, merged 2026-11-12 (PR #71 `e791dbc0`); backend 138 is on dev at contract 2.28:** on QC-Link 2.28 or newer `sync_test_cases`'s one-time adoption pass reads only the cases that have the `source:` label and no source ID (`hasSourceId=false`), so a large already-adopted project (IFC, ~4,900 cases) is no longer refused by the 2,000-case cap; older servers keep the bounded scan and a refusal that now names contract 2.28. `NEWEST_USED_CONTRACT` 2.28. Gate 9 not pursued.
- **Next free feature number: 139.**


## The four decisions that shape everything here

From [`BRD-INTEG-2`](../qc-link-backend/specs/brds/BRD-INTEG-2-qc-link-mcp-server.md) §7, settled
2026-09-16. The BRD was **approved the same day and has no open questions** — it authorizes
implementation. Do not relitigate these; do design against them.

| | Decision | What follows from it |
|---|---|---|
| §7.1 | **Self-hosted** — each QA runs their own copy against their own token. No hosted endpoint. | Distribution is the hard problem, not hosting. There is no deployment to update — there are N laptops running whatever their owner last installed. |
| §7.2 | **stdio** at launch | Nothing may assume a network-reachable server exists. |
| §7.3 | **Calls the QC-Link REST API**, never Postgres | Authorization and audit are *inherited*, not re-implemented. No database credential ever lands on a developer machine. |
| §7.4 | **Its own repository** | MCP work spans three repos. The old `qc-link-backend-mcp` shell was deleted, not promoted — its README described a direct-database design §7.3 rules out. |

## Read these first

Load on demand, not all at once.

| Need | File |
|---|---|
| **The SDD contract — artifact chain, requirement validity, the nine gates, DoD, governance** | [.specify/memory/constitution.md](.specify/memory/constitution.md) |
| Where BRDs, feature folders and functional suites live | [specs/README.md](specs/README.md) |
| What `.claude/` holds and how it stays in step with the peer repos | [.claude/README.md](.claude/README.md) |
| Artifact templates the scripts copy for you | [.specify/templates/](.specify/templates/) |
| **The BRD that authorizes this repo** | `../qc-link-backend/specs/brds/BRD-INTEG-2-qc-link-mcp-server.md` |
| The API contract this server consumes | `../qc-link-backend/specs/api/` |

Where any other document disagrees with the constitution, **the constitution wins**.

## Repo map

| Path | What |
|---|---|
| [src/](src/) | `tools/` (schema + argument mapping) · `client/` (HTTP to QC-Link, knows nothing of MCP) · `mappers/` (API shapes → shapes a model reads well). Unit tests sit beside the code. |
| [tests/integration/](tests/integration/) | Tools driven against a **real running QC-Link** — gate 4 |
| [specs/](specs/) | `brds/` · `functional/` (case suites) · `<NNN>-<slug>/` (feature folders) |
| [.specify/](.specify/) | `memory/constitution.md`, 7 templates, the bash workflow scripts and the validator |
| [.claude/](.claude/) | 9 `speckit.*` commands, 7 `qc-*` skills, 5 agents, 4 hooks, `settings.json`, `state/` |

The peer repos live at `../qc-link-backend` and `../qc-link-frontend`. Read them when a feature
spans more than one; never edit them from a session rooted here, and **never import from them** —
this server talks to QC-Link over HTTP like any other client.

## Three layers, and they do not blur

```
tool  ──►  client  ──►  QC-Link REST API
  │          │
  │          └── speaks HTTP. Knows nothing about MCP.
  └── declares its schema, maps arguments → client call → result
                 mapper: API shape → the shape a model reads well
```

A tool that builds a URL, or a client that imports the MCP SDK, has crossed a boundary.

## Commands

```bash
npm ci
npm run build              # gate 2 — tsc
npm run lint               # gate 2 — eslint at --max-warnings 0 (NO baseline, ever)
npm run typecheck          # tsc --noEmit
npm run test:unit          # gate 3 — vitest over src/
npm run test:integration   # gate 4 — vitest over tests/integration, needs QC-Link running
npm run mcp:dev            # the stdio server, watched
npm run spec:validate      # the active feature against the constitution
npm run spec:validate:all  # the validator's own fixture suite
```

Or just `/qc-gate`, which runs them in gate order and reports the table.

**Gates 4 and 8 need a running QC-Link**, started in the peer repo:

```bash
cd ../qc-link-backend && docker compose up -d postgres redis && npm run dev   # :3000
```

Configuration is three variables, in the environment of the MCP client (never committed):
`QC_LINK_TOKEN` — a personal access token created at `<QC-Link web address>/settings?tab=pat`
(Settings → API tokens) — plus **either** `QC_LINK_API_URL` (the full API root; wins for requests when
both are set) **or** `QC_LINK_URL` (the API host's origin; the API path is discovered from
`/.well-known/qc-link.json`, and discovery never moves the origin requests go to). The token's shape
and checksum are checked locally before any request, and at startup the server asks QC-Link what the
token is (contract ≥ 2.5; below that it starts with permission and expiry unknown). **There is
deliberately no `DB_*` variable and there must never be one.**

## The nine gates

`spec impl unit integration bdd k6 e2e live deploy` — the same nine names as the peer repos, because
scripts, hooks and CI grep for them. What differs here is applicability and, for gate 9, meaning:

| Gate | Here |
|---|---|
| 2 **impl** | `--max-warnings 0`. **No baseline, ever** — see below |
| 4 **integration** | tools against a **real** QC-Link, not a mocked client |
| 6 **k6** | `[~]` by default — no HTTP surface of its own. Not absolute: a tool that drives the API hard may still carry one |
| 7 **e2e** | `[~]` **always** — there is no UI here and never will be |
| 8 **live** | through a **real MCP client**. Never `[~]` |
| 9 **deploy** | means **release** here. Never `[~]` |

### Gate 2 — zero warnings, and no baseline

`qc-link-backend` carries a frozen lint baseline (see the backend's `.lint-baseline`, 51 on 2026-11-04; this repo has none) because it inherited real debt and a
ratchet was the honest way to pay it down. **This repo started empty.** A baseline here would not be
a concession to history — it would be permission to create the debt. `--max-warnings <n>` for any
`n > 0` is a regression, not a pragmatic choice.

### Gate 8 — live validation means a real MCP client

**A unit test calling the tool handler directly is not gate 8.** It skips the protocol layer and the
tool schema the model actually sees — which is exactly where this repo's bugs will live. Drive the
tool from Claude Code, or any MCP client, against a running QC-Link, and record the invocation and
the result.

**One negative path is mandatory and specific to this repo**: a tool invoked with a token whose role
may not perform the action must **surface the refusal**. A tool that quietly returns an empty result
where the API returned 403 has failed gate 8 even though nothing threw.

### Gate 9 — deploy means release

> **Superseded 2026-12-02: the package is now published to npm and the repo is public.** The 2026-11-04 ruling below (no tagged release, no npm publish — QAs clone this repo and
> link it (`npm run setup`, `npm run update`). Every `deploy` line in the `tasks.md` files reads `[!] 9 (…)` pointing at that
> ruling, with the clean-clone smoke below as the evidence that the install path works. Principle XII of the constitution
> still reads "published release"; **it has not been amended** — amend it (`/speckit.constitution`) if the ruling is to become a
> rule rather than a recorded exception.

There is no environment to sync and no image to promote. What there is instead is worse: **N
machines running whatever version their owner last installed.** Evidence is a tagged release,
installed from the published artifact on a machine that is **not** your working tree, and smoke-
checked through a real MCP client. When a change needs backend behaviour newer than the last
release, **say which QC-Link version it requires** — at the moment it is true, not later from a bug
report.

## GitHub workflow

- **Repo**: `MyTestBase/qc-link-mcp` · **Board**:
  [45](https://github.com/orgs/example-org/projects/45/views/1) — **all three repos'
  issues live on this one board**.
- **One issue per feature per repo.** A cross-repo feature produces a **pair** (or a trio) of issues
  referencing each other.
- Every issue is **assigned to `example-user`** on creation. Issues are created and updated in the
  flow, without asking first.
- **Branches**: `<type>/<NNN>-<slug>`, types `feat fix chore refactor test docs`.
- **Pull requests are opened by hand.** The org-shared auto-PR workflow is opt-in and off for every repo (owner,
  2026-11-03): after pushing, `gh pr create`, one PR only. A PR build deploys to **dev**; a merge to `main` promotes to
  **QA**. Ask before merging.
- **One commit per task**: `<type>(<scope>): <summary> [T<phase>.<n>]`, `<scope>` being `mcp`,
  `specs` or `sdd`. A **Git Note** records the task's gates and live evidence —
  `git push origin refs/notes/commits`, since a plain push does not carry notes.

> ### ⚠️ Feature numbering — read before `/speckit.specify`
>
> One feature number spans every QC-Link repo. `create-new-feature.sh` **discovers** peers — any
> sibling `qc-link-*` directory that is a git repo — rather than naming them, so this repo is
> included automatically.
>
> That discovery is a **fix** applied on 2026-09-16 ([backend #105](https://github.com/example-org/qc-link-backend/issues/105)).
> Before it, the script carried a hardcoded backend↔frontend map, and a third repo fell through to
> its own local maximum — which for a fresh repo is zero. **If you are working in a checkout whose
> `create-new-feature.sh` still has that `case` statement, do not allocate a number with it**; it
> will collide silently, and the numeric prefix is how every script and hook resolves a feature
> folder from a branch.

## Hard rules

1. **Never commit or push to `main`/`master`.** Hook-enforced (`guard-branch.sh`).
2. **No code before the spec is `Approved` and a GitHub issue exists on board 45.** Hook-enforced for
   `src/` (`guard-spec.sh`).
3. **No database access, ever.** No `pg`, no `typeorm`, no connection string — in source or in
   tests. A database driver in `package.json` is a constitutional violation, not a design debate.
4. **Access is exactly the authenticated user's access.** No tool grants anything that user could
   not do in the UI. If a tool seems to need more, the answer is a change to the API's
   authorization — not a workaround here.
5. **Never mask a refusal.** A 401/403/404 becomes an error result the caller sees. `catch { return [] }`
   around an API call is the worst line that can be written in this codebase: the agent above reads
   an empty list as "there is nothing there", not "you may not see this".
6. **Never retry a refusal**, and never fall back to a second credential.
7. **Never log the token** — not at debug level, not in an error, not in a tool result.
8. **Validate every tool argument at the boundary.** Arguments come from a language model: treat
   them as not merely malformed but invented.
9. **Tool descriptions are part of the contract.** The text a model reads to choose a tool is
   behaviour, not documentation — changing it changes which tool gets called. Review and version it
   like code.
10. **Destructive tools are bounded.** No single tool call deletes more than one entity without an
    explicit, specific confirmation. The only destructive tools are `delete_shared_step` (one group, exact-name confirmation) and `unlink_automation` (one automation link of one case, never the case).
11. **No `any`.** A cast that launders an `any` is the same violation with extra steps.
12. **No commit or push without gate 8 live validation**, including the role-refusal negative path.
13. **Every test names the requirement it proves, in its title** — `it('[FR-7] surfaces the 403 …')`.
14. **Report gates honestly.** A gate that could not run is `[!]` BLOCKED with the reason, never
    "passed". Never tick a box on a subagent's word — re-run it.
15. **Ask, don't guess**, when a choice has lasting consequences — and always attach a
    recommendation.

<!-- ACTIVE FEATURE: managed by .specify/scripts/bash/update-agent-context.sh -->
**Active feature**: none in flight (last merged: `136-mcp-automation-links`, 2026-11-11 — see Current state; 17 read, 17 write tools; unit 770; feature 151 `151-mcp-cycle-report-share` now: 22 read, 19 write). Previously in flight: `129-mcp-cycle-status` amendment 0.5.0 (qc-link-mcp#60, Approved by the owner 2026-11-05): adopts backend 130 / contract 2.22 — `excludeClosed` on `list_test_cycles` and the coded closed-cycle and automation-in-progress refusals; no new tool (16 read, 14 write). Last built and merged: `135-shared-steps-sync-gaps` (spec 0.2.x, Approved 2026-11-05; qc-link-mcp#56 closed; backend half #737/#738) — Phase A is built and merged (#57, #58: shared steps end to end, `get_shared_steps`, `create_shared_step`, `update_shared_step`, `delete_shared_step`, `{sharedStep}` steps) and Phase B is built and merged (#59: contract 2.25 — shared references in sync, provenance, version guard, `updatedSince`, field-level preview; walked live; unit 631). Gate 9 is not pursued for this server (owner ruling 2026-11-04). Earlier:
`131-mcp-case-sync` (spec 0.1.3, Approved 2026-11-04; PR #49; unit 423 green; live walks on QC-Link 2.22; backend 132 and 133 adopted by 134) and
`129-mcp-cycle-status` (spec 0.4.0, Approved 2026-11-03; PRs #41, #43, #45; unit 345 green; live walks done against QC-Link 2.21/2.22) and
`128-mcp-write-surface` (Approved 2026-11-02; #37). `106-mcp-read-surface` is built (23/24 task lines; `T5.3` release
gate **not pursued** — owner ruling 2026-11-04: no npm publish — since superseded, the package is on npm) — addresses `BRD-INTEG-2.1` (read).
`124-pat-token-handling` merged 2026-10-26. **`BRD-INTEG-2.2` (write) is partly implemented** by 128, 129 and 131 (`BRD-INTEG-2` 1.3.2); the bulk idempotent corpus push is built by 131 as `sync_test_cases` (no backend endpoint needed); not yet built:
test plans, automation trigger, evidence, defect creation, and any delete other than a shared step group (the deletion exception, owner D-2 2026-11-05).
Backend `130-cycle-lifecycle` (Implemented 2026-11-03, contract 2.22) now enforces the closed-cycle rules in the API; this server still
holds them locally so it behaves the same against an older QC-Link.
<!-- /ACTIVE FEATURE -->
