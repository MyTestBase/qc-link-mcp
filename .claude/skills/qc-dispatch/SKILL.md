---
name: qc-dispatch
description: Split a feature's tasks across specialist subagents within qc-link-mcp and run the independent ones concurrently, then reconcile what they return. Use when distributing work across subagents, parallelizing a feature, or when the user says "split this work", "run agents in parallel", "who should do what", "divide this up", "use subagents" - and when starting implementation of any multi-task feature.
---

# qc-dispatch — splitting a feature across subagents, within this repo

One agent doing everything serially is the slow path and the forgetful one. This skill says who owns
what, what may run at the same time, how to brief an agent that starts with no context, and how to
reconcile the results. The gate model and the evidence rules it defers to live in
[.specify/memory/constitution.md](../../../.specify/memory/constitution.md) Principles IV, V and XI.

**Lanes are now within one repo.** `qc-link-mcp` and `qc-link-backend` are separate Claude Code
sessions, not workspaces of one monorepo — there is no single orchestrator that can dispatch a lane
into the other repo's working tree. A cross-repo feature is coordinated by **agreeing the contract
first**, in `specs/<NNN>-<slug>/contracts/`, then each repo's session runs its own `/qc-dispatch`
independently against that contract. See "Cross-repo coordination" below before assuming you can
dispatch across the boundary.

You — the orchestrator of *this* repo's session — remain accountable. **A subagent's claim is a
claim, not evidence.** You verify before you tick a box.

## (a) The roster — this repo's slice of the six roles

Design §8 defines six roles, replacing the larger specialist roster this design retires; `designer`
is frontend-only and does not exist here. In this repo the roles that actually dispatch are:

| Agent | Owns | Gates it closes |
|---|---|---|
| `product-owner` | Market research and technical feasibility → `specs/brds/feasibility/<slug>.md`. Runs before the BRD | none — it decides whether there is work at all |
| `architect` | Architecture for anything new, review of existing structure. Output: `specs/<NNN>-<slug>/research.md` and ADRs. **Owns the API contract in `contracts/`** when a feature spans both repos | none — it feeds `coder` |
| `spec-author` | `specs/<NNN>-<slug>/spec.md`, `plan.md`, `tasks.md` — `FR-*`/`NFR-*`, acceptance criteria, Technical Decisions, traceability matrix. **Drafts only — only a human sets `status: Approved`** | 1 (drafts) |
| `sdet-reviewer` | Two modes: **design** (`/qc-functional` — the black-box case suite in `specs/functional/`) after spec approval, and **review** (read-only, before commit/merge — re-runs what was claimed, reports gaps) | none — verifies, never ticks |
| `coder` | `src/` — tool definitions and schemas, the QC-Link REST client, mappers, argument validation, **and its own tests** (vitest unit + integration against a real QC-Link) | 2–8 |

No other specialist roles exist in this design — the five above are the whole roster for this repo.
Where a gate needs deeper or separate test work than `coder` writes as part of finishing a task, that
work is still `coder`'s to do in this repo (there is no separate test-writing role here); reach for a
second concurrent `coder` lane on a different file boundary instead of inventing a role.

Gate **8 live** is single-threaded — one running app, one journey at a time — so it is never split
across concurrent lanes, and it never runs while another lane is still changing the code under it.
You and `sdet-reviewer` (review mode) verify the evidence is specific; "tests pass" is not live
validation.

**Every agent owns its own git flow and its own issue updates** — it commits the paths it produced,
pushes (which opens or refreshes the PR automatically), transitions the issue at *its* stage, and
comments its evidence as each gate closes. The conventions are in
[`/qc-gitflow`](../qc-gitflow/SKILL.md); the lifecycle and board ids are in
[`/qc-issue`](../qc-issue/SKILL.md). The one exception is shared files: `tasks.md` and the issue body
have a single writer — you.

## (b) How to split a feature, within this repo

The unit of parallelism is **one task in `tasks.md`**, and `[P]` in the template already means
"different files, no shared state". Confirm the marking rather than trusting it — the planner marked
it before the code existed.

| Situation | Concurrent? | Why |
|---|---|---|
| Service lane and route/controller lane for the same requirement, once the service's interface is agreed | **Yes** | Different files, one seam (the function signature). |
| A new QC-Link API endpoint and the tool that calls it | **No** | The tool lane would be coding against an endpoint that does not exist yet. The backend half lands first; this repo is a consumer. |
| Different files, no shared state — two unrelated endpoints in the same feature | **Yes** | Nothing to collide on. |
| Same file, two tasks | **No** | Two agents editing one file produces a merge you have to referee. Sequence them. |
| Spec authoring and implementation | **Never** | Implementation may not begin before `status: Approved`. A spec being written is a spec that can still change. |
| Test authoring for a task still being implemented | **No** — sequence it after | Tests written against a moving implementation are written against a guess. |
| Two tasks touching the same tool or the same client module | **No** | See (f). |
| The backend half and the frontend half of one cross-repo requirement | **Not a lane this skill dispatches** — see "Cross-repo coordination" | They are two separate Claude Code sessions, not two lanes of one dispatch. |

Everything else is judgment: if you cannot name the file boundary between two lanes, they are one
lane.

## (c) The dispatch procedure

1. **Read `tasks.md`.** Take the open tasks for the phase you are running, with their `FR-*`, their
   `files:` lines and their gate rows.
2. **Confirm the preconditions.** Spec `status: Approved`. Tracking issue exists and is
   `In progress` (`/qc-issue`). Branch created. Nothing gets dispatched before this.
3. **Fix the contract** if this feature has a `sibling_repo`. Write or re-read
   `specs/<NNN>-<slug>/contracts/<name>.md` — paths, methods, request and response shapes in the
   standard envelope, status codes, error `code` strings, required role per endpoint. If it is not
   written down, the two repos will each invent it, and there is no single dispatch step left that can
   catch the drift — only the seam check in (e) can, and only after both sides exist.
4. **Group into lanes**, all within this repo. Name each lane, its agent, its tasks, its files.
   Anything left over is the sequenced tail — do it after the lanes return.
5. **Launch the lanes in a single message with multiple tool calls.** That is what makes them run
   concurrently; separate messages run them one after another. One brief per lane, written to the
   skeleton in (d).
6. **Reconcile** when they return — section (e).

Write the lane table into the GitHub issue as a comment before dispatching. It is the record of who
was asked to do what, and it is what you check the returns against.

## (d) Writing the brief

A subagent starts with **no context**: not this conversation, not the spec, not the contract, not
what another lane in this repo is doing. Everything it needs is in the brief or it is not there at
all. Every brief carries six things: the feature folder, the exact ids it owns, the files it may and
may not touch, the contract (if any), the gates it must close, and the honesty instruction.

```
Feature: specs/<NNN>-<slug>/  (spec.md is Approved v<x.y.z> — read it first)
Issue:   innago-property-management/qc-link-mcp#<n>   Branch: <type>/<NNN>-<slug>

You own: T<phase>.<n>, T<phase>.<m>  →  FR-<a>, FR-<b>, NFR-<c>
Read the acceptance criteria for those requirements. They are your definition of done.

Contract you must honour (cross-repo features only): specs/<NNN>-<slug>/contracts/<name>.md
Do not deviate from it. If it is wrong or silent on something you need, stop and report —
the frontend session is building against the same document.

Files you may touch:
  src/services/<x>.service.ts, src/controllers/<x>.controller.ts, …
Files you must NOT touch:
  src/tools/<Y>.ts (owned by T<phase>.<k>)  ·  the shared QC-Link client
  specs/**  ·  tasks.md  (the orchestrator ticks the boxes, not you)

Gates you must close, with evidence:
  impl (build green, lint clean at --max-warnings 0 — no baseline here) · unit (≥80% on changed files) · integration
  [~] k6 — N/A: <reason>            (say so if you disagree)
  bdd and live are not yours in this lane — the lane doing the final integration owns them.

Report honestly: the exact command you ran, the real counts and coverage number, and the real
failure output for anything red. A gate you did not run is BLOCKED with the reason — never
"passed", never omitted. Your report will be re-verified.
```

Two rules that save the most time: name the files it must **not** touch (a lane with no stated
boundary will helpfully fix another lane's code), and forbid it from ticking `tasks.md` (two agents
editing the same checklist is the one merge conflict you will get every single run).

## (e) Reconciliation

When the lanes return, you do six things, in this order.

1. **Verify every claimed gate yourself.** Run `/qc-gate`. Do not trust a report — build the repo, run
   the suites, read the coverage number on the changed files. A subagent's claim is a claim; the
   command output is the evidence.
2. **Check the halves integrate**, within this repo — the routes a controller lane wrote call the
   service another lane wrote, with the field names and error `code` strings actually matching.
3. **If this feature has a `sibling_repo`**, confirm the seam against the contract, not against the
   other repo's code (you cannot see it from here): the response shape this repo actually returns
   matches `contracts/<name>.md` byte for byte. A mismatch here is a contract violation regardless of
   what the frontend session assumed — flag it and fix this side, or comment on the shared contract
   file if the contract itself was wrong.
4. **Resolve conflicting edits.** Same file touched twice, a duplicated helper, two shapes for the
   same DTO. Fix them yourself — do not send it back for a round trip.
5. **Confirm gate 8 live validation.** Drive the running app, walk the whole journey the BRD
   describes plus one negative path (wrong role, bad input, cross-tenant id), and record the
   request/response. Do this **after** every implementer lane is done — never while the code under it
   is still moving — and never as two concurrent lanes against one dev server.
6. **Tick `tasks.md`** — the gates you verified, with the evidence on the `evidence:` line. Then
   **comment the evidence per gate on the GitHub issue** (`/qc-issue`), and move the card. If a lane
   came back blocked, comment that immediately with what decision would clear it.

If verification contradicts a lane's report, fix the code and say so in the issue comment. Do not
quietly re-run until it goes green.

## (f) What not to parallelize

- **The shared QC-Link client.** One lane at a time. Two lanes adding methods to it is one file
  from the same base produce a broken ordering that only shows up on a clean database.
- **Anything touching the same tool.** Two agents editing one tool's schema is one file conflict and
  two contradictory descriptions of what the tool does. One lane owns a tool for the whole run.
- **Gate 8 live validation.** Single-threaded and last: one running app, one journey.
- **`tasks.md` ticks and the issue body.** One writer — you.
- **The spec, plan or contract while lanes are running.** Changing the contract mid-flight is the
  Spec-Change Protocol, not an edit: stop the lanes, classify, version, re-dispatch — and if the
  contract spans both repos, tell the sibling session before its lanes build further against a
  contract you are about to change.

## Cross-repo coordination

A cross-repo feature is **not** a dispatch this skill performs across the boundary — there is no
process that can launch a lane inside `qc-link-backend` from a `qc-link-mcp` session. Instead:

1. `architect` (or whoever is doing the design pass) writes
   `specs/<NNN>-<slug>/contracts/<name>.md` — request/response shapes, status codes, error codes,
   required role per endpoint — **before either repo starts implementing**.
2. Each repo works its own half independently, dispatching its own lanes with `/qc-dispatch` inside
   its own session, honouring the contract as the shared source of truth.
3. Neither side waits for the other to finish coding — only for the contract to exist and be agreed.
   The seam is checked at reconciliation time in each repo (step (e).3 above), against the contract
   document, not against the other repo's live code.
4. If the contract needs to change once one side has started, that is a Spec-Change Protocol event in
   **both** repos, not a silent local adjustment — tell the sibling session (or its human) before you
   proceed on a changed contract.

## (g) Worked example — audit export, backend half

`specs/042-audit-log/spec.md`, `Approved`, `sibling_repo: qc-link-backend`. Issue
`innago-property-management/qc-link-mcp#88`, `In progress`, branch `feat/042-audit-log`.
Requirements owned here: `FR-1` `GET /api/audit/export` returns a CSV scoped to the caller's company;
`FR-2` 403 for a Viewer, 200 for a Super Admin; `NFR-1` p95 < 2s for a 10k-row export at 20 VU.

**Contract, fixed before dispatch** — `specs/042-audit-log/contracts/audit-export.md`:
`GET /api/audit/export?from=&to=`, standard `{success,data}` envelope for the error path, CSV body
with `Content-Disposition: attachment` on success, `403 FORBIDDEN` for non-Super-Admin, every row
scoped to `companyId`.

**Lane A — `coder`.** `T2.1`–`T2.3`: the audit-export tool, its client method, its mapper, and its
script for `NFR-1`. Depends on the contract only — no other lane's output.

Nothing else runs concurrently here — this feature's backend half is one cohesive service with no
independent file boundary worth splitting, so the whole implementation is one lane. Concurrency would
have been worth naming if, say, the CSV-formatting logic and the RBAC middleware touched disjoint
files with no shared state; they do not here, so a second lane would just be a merge conflict waiting
to happen.

**Reconciliation**: `/qc-gate`, confirm the actual response headers and 403 body match
`audit-export.md` exactly (the frontend session is building its download button against that same
document), gate 8 — call the endpoint as a Super Admin and as a Viewer, and once as a second company's
Super Admin against the first company's date range to confirm scoping. Then tick `tasks.md`, comment
the per-gate evidence on `#88`, and note in the comment that the frontend's sibling issue can proceed
against the now-verified contract.
