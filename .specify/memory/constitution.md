<!--
Sync Impact Report — 2026-09-16
Version: (none) → 1.0.0  [initial ratification]
Adopted from:
  - qc-link-backend Constitution v1.0.0 (ratified 2026-09-15) — the parallel copy this is derived from
Re-expressed for the standalone qc-link-mcp repository: an MCP server, not an HTTP service. No
  database, no UI, no migrations, and a REST client where the backend has repositories.
Principles ratified: I Artifact Chain · II Identifier Traceability · III Requirement Validity &
  Versioning · IV Nine Stage Gates · V Live Local Validation · VI Authorization Inheritance &
  Security · VII Layered Architecture & Type Safety · VIII Derived Status · IX Clarify Before You
  Build · X Functional Coverage & Automation Benchmark · XI Distributed Execution · XII Release
Changed from qc-link-backend v1.0.0:
  - IV  gate 4 (integration) retargeted: MCP tools against a running QC-Link API, not API + DB
  - IV  gate 6 (k6) defaults to [~] — this server exposes no HTTP surface of its own to load
  - IV  gate 7 (e2e) is [~] permanently — there is no UI here and there never will be
  - IV  gate 2 lint is zero warnings; this repo has no baseline and introducing one is a regression
  - VI  rewritten: this server INHERITS authorization from the QC-Link API and may never widen it.
        Tenant filtering, RBAC and CSRF are the API's job; the rules here are about not defeating it
  - VII "no direct database access, ever" added as a hard rule (BRD-INTEG-2 §7.3)
  - XII gate 9 keeps the name `deploy` (shared vocabulary) but demands a published release,
        installed elsewhere and smoke-checked — the server is self-hosted, so there is no ArgoCD
        sync to point at and distribution is the gate that matters
Companion documents at ratification:
  ⏳ specs/README.md               (created with this scaffold)
  ⏳ CLAUDE.md                     (created with this scaffold)
  ✅ ../qc-link-backend/.specify/memory/constitution.md   (parallel copy, ratified 2026-09-15)
  ✅ ../qc-link-frontend/.specify/memory/constitution.md  (parallel copy, ratified 2026-09-15)
Follow-up TODOs:
  - No code exists yet. Gate commands in IV/V name scripts that package.json must provide before a
    feature closes a gate; the scaffold ships runnable lint/test/build scripts so they are not
    aspirational.
-->
---
title: qc-link-mcp Constitution
version: 1.0.0
ratified: 2026-09-16
last_amended: 2026-09-16
---

# qc-link-mcp Constitution

**Version**: 1.0.0 · **Ratified**: 2026-09-16 · **Last amended**: 2026-09-16

Authoritative for Spec-Driven Development in **this repository**. Every agent — Claude, any other
assistant, and every human — obeys this file. It says *what makes an artifact valid* and *what
counts as evidence*. Where any other document disagrees, this file wins.

**`qc-link-backend` and `qc-link-frontend` carry parallel copies of this constitution.** The three
files are kept deliberately identical except for three things: **gate applicability**
(Principle IV), **repo-specific names and paths**, and **rules that apply only to one repo's stack
or roles** — the frontend's React Query / Zustand rules and its `designer` role are absent here, the
backend's TypeORM, migration and `specs/api/` rules are absent here, and this file's
authorization-inheritance and release rules are absent there. Those three are deliberate
differences, not drift: do not reconcile them. Everything else is shared, and a change to one is
applied to the others **in the same session** — an amendment landing in one repo alone is an
incomplete amendment, and the next cross-repo feature will trip over it.

**This repo is the newest of the three and the only one with no code yet.** Where a rule below names
a command, the scaffold provides it; where it names a file that does not exist, creating it is part
of the first feature, not a reason to skip the rule.

Companion documents:

| Document | Says | State |
|---|---|---|
| `specs/README.md` | Where BRDs, feature folders and functional suites live | created with this scaffold |
| `CLAUDE.md` | The operating manual — commands, flow, hard rules | created with this scaffold |
| `../qc-link-backend/.specify/memory/constitution.md` | The backend's parallel copy of this contract | ratified 2026-09-15 |
| `../qc-link-frontend/.specify/memory/constitution.md` | The frontend's parallel copy of this contract | ratified 2026-09-15 |
| `../qc-link-backend/specs/brds/BRD-INTEG-2-qc-link-mcp-server.md` | The BRD that authorizes this repo's existence | Draft; all blocking questions settled |

These are referenced by path, not by link, because at ratification not all of them exist yet. A link
that resolves to nothing is worse than a path.

---

## Principle I — The Artifact Chain (NON-NEGOTIABLE)

Every line of production code traces back to a business requirement through an unbroken chain:

```
BRD  ──►  spec.md  ──►  plan.md  ──►  tasks.md  ──►  code  ──►  tests
BRD-*     FR-*/NFR-*     phases       T<phase>.<n>    (impl)    titles cite FR-*
```

| Stage | Lives in | Owner |
|---|---|---|
| **BRD** — business intent, no solution detail | `specs/brds/BRD-<AREA>-<n>-<slug>.md` | Product / requester |
| **spec.md** — the acceptance contract | `specs/<NNN>-<slug>/spec.md` | `spec-author` (drafts) + human (approves) |
| **plan.md** — phased approach, gates declared | `specs/<NNN>-<slug>/plan.md` | `spec-author` |
| **tasks.md** — ordered, gated tasks | `specs/<NNN>-<slug>/tasks.md` | `spec-author`, then the orchestrator alone |
| **code** | `src/` | `coder` |
| **tests** | unit · integration (tools against a running QC-Link API) · BDD | `coder` |

**No skipping links.** Code with no `FR-*` behind it is unauthorized scope. An `FR-*` with no test
is an incomplete task, not a completed one.

**Violation looks like**: a commit touching `src/` whose message cites no `T<phase>.<n>`, or a diff
whose files appear in no task in `tasks.md`. Revert the scope or write the requirement — do not
retro-fit an `FR-*` to code that already exists and call the chain intact.

## Principle II — Identifier Traceability

IDs exist so that a single `grep` answers "what covers this requirement?".

| Kind | Format | Example | Scope |
|---|---|---|---|
| BRD requirement | `BRD-<AREA>-<n>` | `BRD-NOTIF-4` | Global, stable forever |
| Functional requirement | `FR-<n>` | `FR-7` | Within one feature spec, **in one repo** |
| Non-functional requirement | `NFR-<n>` | `NFR-2` | Within one feature spec, **in one repo** |
| Task | `T<phase>.<n>` | `T2.3` | Within one feature's `tasks.md` |
| Fully qualified | `<feature>-<repo>:FR-<n>` | `042-backend:FR-3` | Cross-repo / cross-feature references |

**FR namespaces are per-repo.** `qc-link-mcp` numbers its tool-surface requirements from `FR-1`, as
`qc-link-backend` and `qc-link-frontend` each number theirs. The three do not share a namespace. A
cross-repo reference is fully qualified — `042-backend:FR-3`.

The **feature number `NNN` is shared** across the repos even though the FR numbers are not: one
business feature is `042-<slug>` in both repos, cross-linked through the `sibling_*` front-matter
keys (Principle III).

- IDs are **append-only**. Never renumber. A withdrawn requirement is marked `Withdrawn (<reason>)`,
  not deleted (Principle III).
- Every test **names the requirement it proves, in its title**:
  `describe('FR-7: audit log captures entity diffs', …)`, `it('[FR-7] rejects unauthenticated export')`.
  BDD scenarios carry the same tag.
- Verification: `grep -rn "FR-7" specs/<NNN>-<slug>/ src tests` must return the spec, the task, and
  at least one test.

**Violation looks like**: a bare `FR-3` in a comment or an issue that could mean either repo; a test
titled `'returns 403'` with no ID; a spec where `FR-9` follows `FR-7` because `FR-8` was deleted.

## Principle III — Requirement Validity & Versioning (NON-NEGOTIABLE)

A `spec.md` is **valid** only when every rule below holds. An invalid spec blocks implementation,
and `npm run spec:validate` is what says so.

### Front-matter — required keys

Every `spec.md` opens with exactly these keys. A missing key is an invalid spec, not a warning.

```yaml
feature: "042"                    # the shared NNN, quoted so 042 keeps its zeros
slug: audit-log
version: 1.2.0                    # spec semver MAJOR.MINOR.PATCH; see the bump rules below
status: Approved                  # Draft → Review → Approved → Implemented → Deprecated
brd_sources: [BRD-RBAC-3]
repo_role: mcp
sibling_repo: qc-link-backend
sibling_spec: ../qc-link-backend/specs/042-audit-log/spec.md
sibling_issue: innago-property-management/qc-link-backend#88
owner: vishal.tyagi@taazaa.com
last_updated: 2026-09-15
```

`status` ∈ `Draft → Review → Approved → Implemented → Deprecated`. **Implementation may not begin
before `Approved`**, and only a human sets `Approved`. A single-repo feature leaves the `sibling_*`
keys null — null, not absent, so the reader can tell "no sibling" from "nobody filled it in".
`sibling_spec` must point at a path that exists.

### Requirement shape

**Two versions, two shapes.** The **spec** version in front-matter is full semver —
`MAJOR.MINOR.PATCH`, three components, always — because a clarification bumps its patch (rule 3). A
**requirement's own** version is `MAJOR.MINOR` only: requirements take minor bumps and never patch
bumps (rule 4), so a third component would never change. `**Since**` and `**Changed**` name **spec**
versions, so they carry all three components.

Each requirement carries its own version and status:

```markdown
### FR-7 · v1.2 · Active
**Priority**: Must · **Source**: BRD-RBAC-3 §4 · **Since**: 1.0.0 · **Changed**: 1.2.0 (2026-09-15)

The audit-export tool surfaces the API's refusal when the caller lacks `AUDIT_READ`.

**Acceptance criteria**
- AC-7.1 · `qc_audit_export` with a Viewer's token → the tool returns an error result naming the
  refusal; it does not retry, escalate, or present the failure as an empty success
- AC-7.2 · `qc_audit_export` with a Super Admin's token → the tool returns the CSV the API returned
```

Acceptance criteria are numbered `AC-<req>.<n>` and are **mechanically checkable**. "Works
correctly", "is fast", "handles errors gracefully" are not acceptance criteria. "Returns an error
result, not an empty success, when the API refuses with 403" is.

### Change Log

Every spec carries one, and every version bump adds a row:

```markdown
## Change Log
| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 1.2.0 | 2026-09-15 | FR-7 | 401 → 403 | BRD-RBAC-3 clarified: authenticated but unauthorized |
```

### The five versioning rules

1. Requirement IDs are **append-only**. Never renumbered.
2. Requirement status is `Active`, `Superseded by FR-n`, or `Withdrawn (<reason>)`. Never deleted.
3. A **clarification** — wording sharpened, behavior unchanged — bumps the **spec patch** version.
4. A **change** — behavior differs — bumps the **requirement's minor** version, bumps the **spec
   minor** version, sets spec `status: Review`, and requires **human re-approval** before
   implementation resumes.
5. **Every bump adds a Change Log row.** The validator enforces this.

**Violation looks like**: requirement text edited in the diff with `v1.1` still on its heading and
no new Change Log row; an `FR-*` heading that disappeared between two commits; a spec bumped to
`1.3.0` whose `status` stayed `Approved` after a behavior change; a two-component `version:` in
front-matter, which leaves a clarification nowhere to go.

### The rest of spec validity

1. Every requirement maps to ≥1 `BRD-*`, or is explicitly `[DERIVED]` with a reason on the
   `**Source**` line.
2. A **Traceability Matrix** lists `FR-* → task → test file` for every requirement. No orphans in
   either direction.
3. **Non-goals are stated.** A spec that says only what to build invites scope creep.
4. Every BRD open question the spec resolves, and every engineering decision with lasting
   consequences, is recorded in **Technical Decisions** — chosen option, rejected alternatives, why,
   and source (`BRD §n` / `user <date>` / `assumed`). A decision made only in prose is a spec defect.

**As-is specs.** A spec documenting existing behavior is titled `(As-Is Analysis)` and carries
`status: Implemented`. It is a **baseline**, not a contract, and cannot authorize new work — write a
forward spec for the change.

## Principle IV — Nine Stage Gates (NON-NEGOTIABLE)

A task is `[x]` only when every applicable gate has **evidence**. Applicability is decided once,
when the task is written, and recorded in `tasks.md`.

Gate numbering is **identical in all three repos**, so a cross-repo feature reads consistently. Only
the default applicability differs.

| # | Gate | Covers | Evidence | Default here |
|---|---|---|---|---|
| 1 | **spec** | intent | spec `status: Approved`; the task cites ≥1 `FR-*` | applies |
| 2 | **impl** | code | `npm run build` green; `npm run lint` green at **zero warnings** (see below) | applies |
| 3 | **unit** | logic | `npm test` (vitest) test file whose title cites the FR; coverage ≥80% **on changed files** | applies |
| 4 | **integration** | tools against a running QC-Link API | `npm run test:integration` green — the tool exercised against a real QC-Link, not a mocked client | applies |
| 5 | **bdd** | manual / system | Given/When/Then scenario in `manual_tests_bdd.md` citing the FR | applies |
| 6 | **k6** | API performance | — this server exposes no HTTP surface of its own | **`[~]` by default** |
| 7 | **e2e** | UI system | — there is no UI here, and there will not be one | **`[~]` always** |
| 8 | **live** | the real thing | see Principle V | applies |
| 9 | **deploy** | the shipped thing — here, the *distributed* thing | see Principle XII | applies |

**Gate 6 defaults to `[~]` here**, with the reason written every time:
`[~] k6 (N/A: the MCP server exposes no HTTP surface of its own)`. It is a default, not an absolute:
a tool that drives the QC-Link API hard enough to matter — a bulk write, a broad search — may still
carry a load scenario, and §NFR-2's response-sizing rule is exactly the kind of thing that is
cheaper to prove than to assert.

**Gate 7 is `[~]` permanently**: `[~] e2e (N/A: qc-link-mcp has no UI surface)`. Unlike gate 6 there
is no case in which it becomes applicable — this repo will never render anything. It stays in the
list only so the nine gate names read identically across the three repos.

**Gates 8 and 9 may never be marked `[~]`.** There is no change here that cannot be run through a
real MCP client, and none that reaches a QA without being released. A gate that *could not* be run
is `[!]` **BLOCKED with the reason** — never `[~]`, and never "passed".

Marks: `[ ]` pending · `[x]` done with evidence · `[~]` **not applicable, reason required** ·
`[!]` blocked, needs a human, reason required (never silently retried).

Gates run **in order, never batched at the end** — each build gate catches errors while the change
that caused them is still small. Tasks carry the gates inline, so `[x]` cannot be claimed without
visible evidence:

```markdown
- [ ] **T2.3** Add the test-case search tool — `FR-7`, `FR-8`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - evidence: <paths / commands / coverage % / commit sha, filled in as gates close>
```

The nine gate names, in order and in exactly this spelling, are:
`spec impl unit integration bdd k6 e2e live deploy`. Scripts, hooks and CI grep for them.

**Gate 9 keeps the name `deploy` here even though this repo deploys nothing.** What the gate
*requires* is different (Principle XII: a published release, installed elsewhere, smoke-checked) —
its **name** is not, because the nine names are a shared vocabulary that `validate-spec.sh`,
`remind-gates.sh`, `sdd-checks.yaml` and the task template all grep for in three repos. Renaming it
here would buy accuracy in prose and pay for it in exactly the kind of per-repo special case that
produced `create-new-feature.sh`'s collision bug. Read `deploy` as "the gate that gets the change to
the people who use it", and let Principle XII say what that means here.

### Gate 2 — zero warnings, and no baseline

**Gate 2 (impl)** — `npm run build` passes and `npm run lint` passes at `--max-warnings 0`.

**This repo has no lint baseline and must never acquire one.** `qc-link-backend` carries a frozen
879-warning baseline because it inherited real debt and a ratchet was the honest way to pay it down.
This repo starts empty: there is no debt to ratchet, so a baseline here would not be a concession to
history, it would be permission to create the debt in the first place. Adding `--max-warnings <n>`
for any `n > 0` is a regression, not a pragmatic choice.

**When a gate fails**, fix it before moving on. Do not proceed with a failing build, a red test, or
a new lint warning, and do not mark the task done "noting the failure for later".

## Principle V — Live Local Validation Before Commit (NON-NEGOTIABLE)

Green tests are not proof the feature works. **Gate 8 requires the tool exercised through a real MCP
client, against a real running QC-Link, before any commit or push.**

```bash
# in ../qc-link-backend
docker compose up -d postgres redis && npm run dev      # :3000

# here
npm run build && npm run mcp:dev                        # stdio server
```

Then drive it from an actual MCP client — Claude Code, or any other — configured against this
server. **A unit test calling the tool handler directly is not gate 8.** The protocol layer, the
tool schema the model sees, and the shape of what comes back are precisely what that test skips,
and they are where this repo's bugs will live.

- **Tool changes** — invoke the tool from the client as each affected role, and record the prompt
  or invocation, the arguments, and the result the client received.
- **Write tools** — show the resulting state in QC-Link itself, not just a success result.
- **Always** — walk the journey the BRD describes, and include **at least one negative path**: a
  role that may not do it, a missing token, an id belonging to another tenant.

**One negative path is mandatory and specific to this repo**: a tool invoked with a token whose role
may not perform the action must surface the refusal (Principle VI). A tool that quietly returns an
empty result where the API returned 403 has failed gate 8 even though nothing threw.

Record the evidence on the task's `evidence:` line and in the GitHub issue comment. "Tests pass" is
not live-validation evidence.

**Violation looks like**: `live: done` with no invocation or result recorded; a gate-8 tick backed
only by a direct call to the handler function; a negative path described in the future tense.

## Principle VI — Authorization Inheritance & Security (NON-NEGOTIABLE)

**This server has no authorization model of its own, and must never grow one.** Tenant filtering,
RBAC and session handling are the QC-Link API's job. Every rule here exists to stop this repo
*defeating* that, because an MCP server is an unusually easy place to do so by accident: it holds a
token, it runs on a trusted machine, and an agent will ask it for things the user cannot have.

- **Access is exactly the authenticated user's access** (`BRD-INTEG-2.3`). No tool grants anything
  the same user could not do in the UI. If a tool appears to need more, the answer is a change to
  the API's authorization — not a workaround here.
- **No direct database access, ever.** No `pg`, no `typeorm`, no connection string, in production
  code or in tests. Every read and every write goes through the QC-Link REST API (`BRD-INTEG-2`
  §7.3). A dependency on a database driver appearing in `package.json` is a constitutional
  violation, not a design discussion.
- **Never mask a refusal.** A 401, 403 or 404 from the API is surfaced to the caller as an error
  result. Converting a refusal into an empty list, a silent skip, or a retry with different
  credentials is the single worst thing this codebase can do, because the agent above it will read
  the empty result as "there is nothing there" rather than "you may not see this".
- **Never retry a refusal**, and never fall back to a second credential.
- **One token, one user.** The server acts for exactly the user whose token it holds. It never
  caches a result from one identity and serves it to another.
- **No hardcoded secrets.** Environment variables only; `.env*` is never committed. The token is
  read from the environment, never from an argument the model can supply, and **never logged** — not
  at debug level, not in an error, not in a tool result.
- **No stack leakage.** API errors are mapped to a message the caller can act on; internal traces
  and raw upstream bodies do not become tool output.
- **Destructive tools are bounded** (`BRD-INTEG-2.4`). No single tool call deletes more than one
  entity without an explicit, specific confirmation.

**Violation looks like**: `catch { return [] }` around an API call; a `pg` or `typeorm` dependency;
a token in a log line or an error message; a tool that retries a 403; a bulk delete behind a
plural argument with no confirmation.

## Principle VII — Layered Architecture & Type Safety

- **Three layers, and they do not blur.** A **tool** declares its schema and maps arguments →
  client call → result. A **client** speaks HTTP to QC-Link and knows nothing about MCP. A
  **mapper** turns API shapes into the shapes a model reads well. A tool that builds a URL, or a
  client that imports the MCP SDK, has crossed a boundary.
- **Validate every tool argument at the boundary.** Arguments arrive from a language model, which
  is to say from an untrusted, creative source: they are not merely possibly-malformed, they are
  possibly-invented. Nothing unvalidated reaches the client layer.
- **No `any`.** Explicit types on every parameter and return. A cast that launders an `any` is the
  same violation with extra steps. API responses are parsed into declared types, never spread
  untyped into a tool result.
- **Lint at zero** — Principle IV, gate 2. Never introduce `--max-warnings <n>`.
- **Repo boundary**: this repo never imports backend or frontend source, and never reaches into
  `../qc-link-backend/src`. It talks to QC-Link over HTTP like any other client. Copying a type
  from the backend is allowed; importing one across the repo boundary is not.
- **Tool descriptions are part of the contract.** The text a model reads to choose a tool is
  behaviour, not documentation: changing it changes which tool gets called. It is reviewed and
  versioned like code, and `BRD-INTEG-2.5`'s task-shaped surface is judged on it.
- **Coverage floor 80%** on changed files, happy path *and* negative cases.

## Principle VIII — Status Is Derived, Never Asserted

A feature's real status is computed from its `tasks.md` checkboxes:

- no `[x]` → `new` · some `[x]` → `in_progress` · all applicable gates `[x]` → `complete`

Any registry, board card, issue label, or summary that disagrees with `tasks.md` is **wrong in the
view**. Fix the view to match the tasks; never edit tasks to match a view.

## Principle IX — Clarify Before You Build

**Stop and ask** — do not proceed on an assumption — when:

- The business problem, affected users, or definition of "done" is unclear and is not answered by
  the BRD, the spec, this constitution, or `CLAUDE.md`.
- Two or more designs are genuinely reasonable and the choice has **lasting consequences**: a data
  model shape, a public API contract, a tenancy or auth boundary, a migration path, a role boundary.
- An acceptance criterion cannot be made mechanically checkable without a decision only the user can
  make — a numeric threshold, a retention period, which role gets an ability.
- A referenced BRD or spec is missing, contradictory, or has visibly drifted from the code.

**Do not ask** when the answer is already in the BRD, this constitution, `CLAUDE.md`, or the current
code — read first, ask second. Never ask trivia the style rules already settle, and do not surface
open questions that do not block the work in hand.

**How to ask**: batch related questions; quote the exact ambiguous line; **always attach a
recommendation** with trade-offs so the user can confirm in one word; proceed with the clear part
and block only on the genuinely open point. If the user says "use your judgment", proceed — and
write the assumption into Technical Decisions as `Source: assumed — flag for review`.

**A BRD may delegate a question to engineering.** That is a standing instruction: resolve it, record
it in Technical Decisions, and do not re-ask.

## Principle X — Functional Coverage & Automation Benchmark

Once a spec reaches `status: Approved` and its BRD is approved, a **functional case suite** is
designed for the affected modules **before** implementation tests are written. It lives in
`specs/functional/<module>/functional-cases.md` and is authored by `sdet-reviewer` in design mode
(Principle XI).

**Design, don't improvise.** Cases are derived with black-box techniques, and every case records
which technique produced it:

| Technique | Applied to |
|---|---|
| Equivalence Partitioning (EP) | every input with valid and invalid classes |
| Boundary Value Analysis (BVA) | every numeric, length or date bound |
| Decision Table (DT) | rule combinations — role × ownership × state |
| State Transition Testing (STT) | lifecycle entities: issue status, test cycle, invitation, sprint |
| Error Guessing (EG) | the failure modes experience predicts |
| Pairwise | multi-parameter filters and search |
| Use case / journey | cross-role end-to-end flows |

**The tool surface is its own surface.** A backend API case and an MCP tool case for the same
business rule are *different cases*: the API case proves the rule, the tool case proves this server
neither widens it nor hides it. Every tool additionally carries **authorization-inheritance cases**
(a role that may not do it gets a surfaced refusal, not an empty result — Principle VI),
argument-validation cases for arguments a model might invent, and response-size cases where a broad
query could exhaust a context window.

**Tool *selection* is testable, and it is this repo's most distinctive failure mode.** A case may
assert that a described task leads a model to the intended tool. `BRD-INTEG-2.5` is a requirement
about model behaviour, so it needs cases about model behaviour — these will often be `[SEMI]` or
`[MANUAL]` with a reason, which is legitimate; asserting the requirement without any case is not.

**Coverage target: 100%.** Every `FR-*`, every `NFR-*` and every acceptance criterion has at least
one functional case. This is the design goal and it is not negotiable — a requirement with no case
is an untested requirement.

**Automation benchmark: 90–95%** of designed cases. 100% automation is explicitly *not* expected.
Every case carries one of:

| Marker | Meaning |
|---|---|
| `[AUTO]` | automated and running |
| `[AUTOMATABLE]` | designed for automation, not yet written |
| `[MANUAL]` | cannot be automated — **a reason is required** |
| `[SEMI]` | partly automatable — say which part stays manual |

A bare `[MANUAL]` with no reason is a defect. Legitimate reasons include real email delivery and
rendering, third-party OAuth consent screens, visual and aesthetic judgement, exploratory testing,
CAPTCHA, real payment flows, and long-running clock-dependent schedules. "It is hard" is not a
reason.

Each module reports: requirements covered (%), cases automated (%), and the gap list. Falling below
the 90% automation benchmark is not a blocker, but it must be **stated**, not hidden.

## Principle XI — Distributed Execution, Centralized Verification

Work on a feature is **split across specialist subagents**, not performed serially by one agent.
The roster follows the order a feature moves through — feasibility → design → architecture → spec →
code → review:

| # | Role | Agent | Owns / writes | Closes gates | Web |
|---|---|---|---|---|---|
| 1 | **Product owner** | `product-owner` | Market and competitor R&D — official docs, case studies, articles — and feasibility against this codebase. Output: `specs/brds/feasibility/<topic>.md` and a BRD draft. | — | ✓ |
| 2 | **Architect** | `architect` | Architecture for anything new, and review of existing structure with concrete improvements. Output: `specs/<NNN>-<slug>/research.md` and ADRs. Owns the API contract in `contracts/` when a feature spans both repos. | — | ✓ |
| 3 | **Spec creator** | `spec-author` | Synthesises the roles above plus the owner's expectations into `spec.md`, `plan.md`, `tasks.md`. **Drafts only — only a human sets `status: Approved`.** | 1 (drafts) | — |
| 4 | **Coder** | `coder` | Implementation **and its tests** in this repo only: tools, the QC-Link API client, mappers, vitest, integration tests against a running QC-Link. Runs its own git flow and updates its own issue. | 2–8 | — |
| 5 | **SDET reviewer** | `sdet-reviewer` | Two modes. **Design mode** (after spec approval): the functional case suite in `specs/functional/<module>/` using EP, BVA, decision tables, state transition testing, error guessing, pairwise and journey cases. **Review mode** (before commit or merge): reads the diff, re-runs what was claimed, reports coverage gaps, untraceable code, unevidenced gates and spec drift. **Read-only with respect to `src/`.** | — (verifies, never ticks) | — |

A sixth role, **`designer`** (UI/UX research and `design.md`, never production components), exists
only in `qc-link-frontend`. This repo has no UI surface, so it has no `designer`.

**The tool surface is the nearest thing this repo has to a design surface**, and it is the
`architect`'s, not a designer's: how tools are grouped, how many load by default, and what their
descriptions say are decisions with the same "lasting consequences" character Principle IX names.
They belong in `research.md` with the alternatives that were rejected.

- Roles 1–2 require `WebSearch` and `WebFetch`. Roles 3–5 do not.
- The unit of parallelism is a task marked `[P]` in `tasks.md`.
- **The API contract is the synchronization point.** Lanes for the same feature may run concurrently
  only once the contract in `specs/<NNN>-<slug>/contracts/` is fixed. For this repo the contract is
  usually one the **backend already owns** — this server is a consumer, so "fixing the contract"
  often means reading it rather than negotiating it, and discovering mid-implementation that the API
  cannot do what a tool promised is the characteristic failure here.
- **Never parallelize**: spec authoring against implementation (the spec must be `Approved` first),
  two tasks touching the same tool or the same client module, or gate 8 live validation (one running
  QC-Link, one journey — and never while a coder is still changing the code).
- **Every brief is self-contained.** A subagent starts with no context: give it the feature path, the
  exact `FR-*`/`T*` ids it owns, the files it may and may not touch, the contract it must honour, and
  the gates it must close.

**Every role transitions the issue at its own stage, as it happens.** An issue reconstructed at
merge time is a changelog, not a status. Each agent runs its own git flow and its own issue duties —
it commits the paths it produced with a Git Note, and it moves the card and comments its evidence
when *its* stage completes, not at the end:

| Stage | Who | Board → | Comment it posts |
|---|---|---|---|
| Feasibility done | `product-owner` | — | market findings and the recommendation |
| Architecture / contract fixed | `architect` | — | the decision, the rejected alternatives, the contract path |
| Spec drafted | `spec-author` | `Backlog` → `Ready` | the implementation plan, and that `Approved` is the human's to set |
| Functional suite designed | `sdet-reviewer` | — | coverage %, automation %, `[MANUAL]` count with reasons |
| First code change | `coder` | `Ready` → `In progress` | which tasks it has started |
| Each gate closed | `coder` | — | the gate, the command, the real numbers |
| Review | `sdet-reviewer` | — | findings ranked by severity, or "clean" |
| Gates 1–8 green | orchestrator | `In progress` → `In review` | the gate table, then the PR link |
| Merged + released | orchestrator | `In review` → `In QA` | gate 9 evidence (Principle XII) |
| QA verified | orchestrator | `In QA` → `Done` | the closure summary |

Exactly one `status:*` label at a time, and the label and the card must always agree. A stage that
completes without its transition is a violation even when the work is correct.

**A subagent's report is a claim, not evidence.** The orchestrator re-runs the gate itself and
verifies each claimed gate before ticking a box in `tasks.md` or commenting evidence on the issue.
Trusting a lane's self-report is how a plan starts lying.

**Single writer for shared files**: `tasks.md` and the **issue body** have exactly one writer, the
orchestrator. A lane reports its evidence; it does not edit the checklist or the body, or parallel
runs end in merge conflicts. Agents **do** write issue *comments* — comments append, bodies collide.

## Principle XII — Deploy (Gate 9) — which here means *release*

**This repo does not deploy. It distributes.** The gate keeps the name `deploy` for the tooling's
sake (Principle IV); what it demands is set out below and it is not what the other two repos demand.

The server is **self-hosted**: every QA runs their own copy against their own token
(`BRD-INTEG-2` §7.1). There is no environment to sync, no image to promote, no ArgoCD application to
point at. What there is instead is worse, and the gate exists to face it: **N machines running
whatever version their owner last installed.** A merge that never reaches those machines has
changed nothing for anyone.

**Gate 9 is closed after merge, never before.** Evidence, all three:

1. **A tagged release** carrying the change, with its version — the artifact a QA can actually
   install, not a merge commit.
2. **Installed and started from that published artifact**, on a machine that is not the author's
   working tree, with the version it reports recorded. A `npm link` to a local checkout does not
   close this gate; it proves nothing about what anyone else will get.
3. **A smoke check through a real MCP client** against that installed copy — the same journey
   gate 8 walked, with the invocation and the result recorded.

**Version skew is this gate's real subject.** `BRD-INTEG-2` §7.4 records it as the standing risk of
self-hosting: a QA's server can be older than the QC-Link API it calls, and nothing forces an
upgrade. Where a change depends on backend behaviour that is newer than the last release, the gate-9
evidence **says which QC-Link version is required**, so the compatibility statement is written down
at the moment it is true rather than reconstructed later from a bug report.

Gate 9 corresponds to the **`In QA` column on board 45**: the card moves `In review` → `In QA` when
the release is published and installed, and `In QA` → `Done` only when this gate's evidence is
posted on the issue. Gate 9 may never be `[~]` (Principle IV).

**Violation looks like**: a card in `Done` with a merge sha and no release tag; "released" with no
evidence anyone installed it; a smoke check run against the author's working tree; a change that
needs a newer QC-Link with no version stated.

## Definition of Done

**Task DoD** — every applicable gate `[x]` with evidence recorded; `npm run build` green;
`npm run lint` green at **zero warnings**; **live validation through a real MCP client performed
(Principle V)**; committed on a feature branch with a Git Note; the tracking issue updated.

**Feature DoD** — all tasks meet Task DoD; traceability matrix complete with no orphan `FR-*`; spec
`status: Implemented` with its Change Log current; `manual_tests_bdd.md` present; **a functional case
suite under `specs/functional/` covering 100% of the requirements, with its automation percentage
reported and every `[MANUAL]` case justified** (Principle X); `npm run spec:validate` clean; PR
raised, green in CI, and merged; **gate 9 closed — released, installed from the published artifact,
and smoke-checked** (Principle XII); the tracking issue closed with its board card in `Done`.

## Spec-Change Protocol

When implementation reveals the spec is wrong — and it will:

1. **Stop.** Do not silently code the better idea.
2. Classify: *clarification* (spec ambiguous, behavior unchanged) or *change* (behavior differs).
3. Clarification → edit in place, bump the **spec patch** version, add a Change Log row, note it in
   the task evidence.
4. Change → bump the **requirement's minor** version and the **spec minor** version, set
   `status: Review`, add a Change Log row saying what changed and why, and get human sign-off before
   resuming.
5. Never let code and spec diverge silently. Divergence found later is a bug in both.

This is Principle III's versioning rules applied in the moment they bite; where the two are read
together, Principle III governs.

## Governance

1. An amendment states what changes and why — a gap it closes or friction it removes, with evidence
   from real work, not a hypothetical.
2. **Templates this file governs are updated in the same change.** A contract that drifts from its
   own templates is worse than no contract.
3. **The peer repos' copies are updated in the same session.** `qc-link-backend`'s and
   `qc-link-frontend`'s constitutions are this file differing only in the three ways the opening
   section names — gate applicability, names and paths, and stack- or role-specific rules. An
   amendment that lands in one repo alone is incomplete. There are now **three** copies to keep in
   step, not two; the cost of an amendment went up when this repo was created, and that is a reason
   to amend deliberately, not a reason to skip a copy.
4. Version bump: **MAJOR** for a backward-incompatible change to requirement validity (III), the
   gates (IV, V, XII) or DoD; **MINOR** for a new principle or materially expanded guidance;
   **PATCH** for wording that changes no behavior. Update *Last amended* and the Sync Impact Report
   at the top.
5. Amendments bind new artifacts going forward. A feature already `Approved` under a prior version
   stays valid under it, unless the amendment says otherwise.
