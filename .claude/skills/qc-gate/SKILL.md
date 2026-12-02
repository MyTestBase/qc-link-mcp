---
name: qc-gate
description: Run the nine SDD stage gates for the active feature in qc-link-mcp - spec, impl (build+lint), unit, integration, BDD, k6 API performance, e2e, live local validation, and post-merge deploy - and report a pass/fail table with evidence. Use before committing, before pushing, before closing a task or PR, when asked "does it build", "run the gates", "is it green", "verify this", or to check the repo is healthy.
---

# qc-gate — the nine stage gates

Bound to this repo's real scripts. The gate model, evidence rules and N/A rules live in
[.specify/memory/constitution.md](../../../.specify/memory/constitution.md) Principles IV, V and XII.

**Never report a gate you did not actually run.** A gate that could not run is `[!] BLOCKED` with the
reason — never "passed", never silently omitted. Gates 8 (live) and 9 (deploy) may **never** be
marked `[~]`.

## The gates

| # | Gate | Covers | Command |
|---|---|---|---|
| 1 | spec | intent | read `specs/<NNN>-<slug>/spec.md`, confirm `status: Approved` |
| 2 | impl | code | `npm run build` then `npm run lint` (see below — this is a ratchet, not "zero warnings") plus `npm run lint:new -- <changed>` at zero |
| 3 | unit | logic | `npm run test:unit` |
| 4 | integration | API + DB | `npm run test:integration` (needs `(start QC-Link in ../qc-link-backend)`) |
| 5 | bdd | manual/system | scenario in `specs/<NNN>-<slug>/manual_tests_bdd.md` citing the FR |
| 6 | k6 | API performance | `npm run test:k6:health` or the feature's own script under `tests/k6/scripts/` |
| 7 | e2e | UI system | `[~]` **by default in this repo** — "backend has no UI surface; the paired frontend feature covers e2e" — unless the task genuinely adds a backend-driven CLI/console surface, which is rare |
| 8 | **live** | the real running app | Principle V — see below. Never `[~]`. |
| 9 | **deploy** | post-merge | here this means **release**: a tagged release, installed from the published artifact on a machine that is not your working tree, smoke-checked through a real MCP client — all three required; plus the QC-Link version required when the change needs a new one. Never `[~]`. |

Run them **in order**. Do not batch the builds to the end: each build gate catches errors while the
change that caused them is still small.

## 1 · spec

```bash
sed -n '1,20p' specs/<NNN>-<slug>/spec.md      # front-matter
npm run spec:validate                          # the contract, checked mechanically
```

`spec:validate` is the fast way to fail this gate: it checks front-matter, required sections,
untestable criteria, requirements with no task, `[x]` gates with an empty evidence line, `[~]`
without a reason, `live`/`deploy` wrongly marked N/A, a requirement changed without a version bump
and a Change Log row, and a `sibling_spec` pointing at a path that does not exist. Fix the artifact,
never the check.

`status` must be `Approved` (or `Implemented` for a fix to shipped behavior). Re-read the `FR-*` the
task cites. If the spec is ambiguous or wrong, invoke the Spec-Change Protocol before writing code —
do not code the better idea silently.

## 2 · impl — build + lint

```bash
npm run build       # tsc -p tsconfig.build.json
npm run lint        # eslint src --ext .ts, pinned at --max-warnings 0
npm run lint:new -- <changed paths>   # the same rule, zero warnings, on files this task touched
```

**Lint is a ratchet, not a claim.** `npm run lint` passes at up to 0 warnings today — that ceiling
may fall as the backlog is cleaned up, but it may **never rise**, and a task that adds a new warning
outside the files it touched has made the repo worse even while `npm run lint` stays green.
`npm run lint:new` is the actual bar for *this* change: zero warnings on the paths this task added or
modified. **Never write "zero lint warnings" as though that is true of the repo today** — it is true
only of the diff, and only when `lint:new` says so.

## 3 · unit

```bash
npm run test:unit            # vitest --selectProjects unit
```

Every test title names its requirement: `describe('FR-7: …')` / `test('[FR-7] …')`. Happy path **and**
negative cases — auth failures, validation rejections, boundaries, not-found, cross-tenant ids.

Coverage is **not** enforced by `vitest.config.js`, so measure it explicitly, on the files you changed:

```bash
npx vitest --selectProjects unit --coverage --collectCoverageFrom='src/<changed-path>/**/*.ts'
```

Report the number against the 80% floor.

## 4 · integration — the API + DB gate

```bash
(start QC-Link in ../qc-link-backend)
npm run test:integration     # vitest --selectProjects integration --runInBand --forceExit
```

Covers a tool end to end — tool schema → client → QC-Link API → mapper → result — against a **real
running QC-Link**, not a mocked client. Start it in the peer repo first:

```bash
cd ../qc-link-backend && docker compose up -d postgres redis && npm run dev   # :3000
```

If they fail on connection, QC-Link is not up or `QC_LINK_API_URL` is wrong. If they fail with 401,
`QC_LINK_TOKEN` is missing or revoked.

Never `[~]` in this repo — every tool has an API surface behind it, unless the task is genuinely
non-code (docs, process artifacts).

## 5 · bdd — the manual/system gate

Add Given/When/Then scenarios to `specs/<NNN>-<slug>/manual_tests_bdd.md`, each tagged with its
`FR-*`. Cover what automation cannot: cross-role journeys, email content, visual states, permission
boundaries a unit test stubs away. Never `[~]`.

These journey scenarios are the *narrative* layer. The exhaustive per-module case suite lives in
`specs/functional/<module>/`, designed by `/qc-functional` with EP, BVA, decision tables, state
transitions and error guessing. Check both are consistent, and report the module's coverage:

```bash
grep -coE '\bFC-[A-Z0-9]+-[0-9]+' specs/functional/<module>/functional-cases.md   # cases
grep -co '\[AUTO\]'   specs/functional/<module>/functional-cases.md                # automated
grep -co '\[MANUAL\]' specs/functional/<module>/functional-cases.md                # manual
```

Requirement coverage target is **100%**; automation benchmark is **90–95%**. Below the benchmark is
not a blocker, but say so — and every `[MANUAL]` case must carry its reason.

## 6 · k6 — the API performance gate

For any backend API change: a script under `tests/k6/scripts/`, scenario names tagged with the
`FR-*`, thresholds taken from the spec's `NFR-*`.

```bash
npm run test:k6:health       # smoke, always run
k6 run tests/k6/scripts/<feature-script>.js    # the feature's own script, if this task added load-bearing endpoints
```

Record the run: VUs, duration, p95, error rate, and whether the thresholds held.
`[~]` N/A only when no backend API changed — say which of `test:k6:health` or a feature script you ran
and why the other did not apply.

## 7 · e2e — the UI system gate

**Defaults `[~]` in this repo**, reason: "backend has no UI surface; the paired frontend feature
covers e2e." That is a stated default, not an excuse to skip thinking about it — if the task adds a
console command, an admin CLI, or anything else a human drives directly against this repo with no
frontend involved, e2e applies here and the default does not hold. When it does apply, it is a
Playwright spec run from wherever this repo's own e2e harness lives (check for one before assuming
none exists).

## 8 · live — validation against the running app (NON-NEGOTIABLE)

Green tests are not proof the feature works. Before any commit or push:

```bash
(start QC-Link in ../qc-link-backend)
npm run dev                             # :3000, nodemon + ts-node
```

- **API change** → call the real endpoint on the running server as each affected role. Record the
  request, status code and response body.
  ```bash
  curl -i -X GET http://localhost:3000/api/<path> -H "Authorization: Bearer <token>"
  ```
- **Always** → one negative path: bad input, wrong role, or a cross-tenant id.

"Tests pass" is not live-validation evidence. Never `[~]`.

## 9 · deploy — closed after merge (NON-NEGOTIABLE)

Not run before merge, and never claimed early. Once the change has merged and deployed:

- a **tagged release** carrying the change, with its version — the artifact a QA can install, not a
  merge commit,
- **installed from that published artifact** on a machine that is not your working tree, with the
  version it reports recorded (`npm link` to a local checkout does not close this gate),
- a **smoke check through a real MCP client** against that installed copy,
- and, when the change needs backend behaviour newer than the last release, **the QC-Link version it
  requires**, stated here rather than reconstructed later from a bug report.

This repo is self-hosted on QAs' own machines (`BRD-INTEG-2` §7.1): there is no environment to sync
and no image to promote, so "merged" and "in anyone's hands" are further apart here than in the
other two repos. That gap is what this gate exists to close.

Never `[~]` — a change with no release story still needs this gate stated as blocked with the
reason, not skipped.

## Report format

```
Gate                      MCP
1 spec                    Approved v1.2.0
2 impl (build/lint)       PASS / PASS 0 warnings (--max-warnings 0, no baseline)
3 unit                    PASS 142/142, 84% on changed files
4 integration (real API)  PASS 61/61 against QC-Link @ localhost:3000
5 bdd                     3 scenarios FR-7
6 k6 (API perf)           [~] N/A: the MCP server exposes no HTTP surface of its own
7 e2e (UI)                [~] N/A: qc-link-mcp has no UI surface
8 live validation         qc_test_case_search via Claude Code -> 12 results; Viewer token -> surfaced 403, not empty list
9 deploy                  [!] BLOCKED — not yet merged
```

State the overall verdict in one line, then paste the **actual failure output** for anything not
passing. Then tick the gates in `tasks.md`, fill the `evidence:` line, and comment the evidence on the
GitHub issue (see [`/qc-issue`](../qc-issue/SKILL.md)). An `[x]` with an empty evidence line is not
done.
