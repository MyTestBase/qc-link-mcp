# Status history (archived)

Archived status narrative moved out of `CLAUDE.md` on 2026-11-04 so the operating manual stays short. The blocks below are **verbatim**
as they stood in `CLAUDE.md` (the `> ` quote prefix is kept); they are history, not current state. Facts in them may be stale: for
example the backend lint baseline is `.lint-baseline` (51 on 2026-11-04), and gate 9 is not pursued (owner ruling 2026-11-04). The
current state is in [CLAUDE.md](../CLAUDE.md).

> **Status as of 2026-10-26 (the block below is history; the current state is in the *Active feature* block at the end of this file).** Feature `106-mcp-read-surface` (§BRD-INTEG-2.1, read-only) is built:
> the stdio server, the HTTP client, and **14 tools in total** — 13 task-shaped read tools **plus** the
> `qc_link_read` escape hatch (`src/tools/registry.ts`; cap 15). Not "14 tools + an escape hatch":
> the escape hatch is the fourteenth. **23 of 24 task lines `[x]`** (`specs/106-mcp-read-surface/tasks.md`);
> only `T5.3` (the tagged-release gate 9) is open. **§BRD-INTEG-2.2 (write), `Priority: Critical`, has
> no implementing feature yet and is not yet specced** — nothing here writes to QC-Link, by design
> (`QcLinkClient` exposes only `get`).
>
> **Write surface — feature `128-mcp-write-surface` (2026-11-02, #36, spec Approved the same day)** — four
> tools in a **separate write group** (`src/tools/writeRegistry.ts`): `create_test_cycle`,
> `record_test_results`, `create_test_case`, `update_test_case`. They are registered **only when startup
> introspection says the token is `read_write`** (a read token, or an unknown permission, sees the 14 read
> tools). `QcLinkClient` is still GET-only; writes go through `QcLinkWriteClient` (a subclass with `post`
> and `put` only, the write guard first, **one attempt, never retried**). No tool deletes (retire =
> `status: deprecated`). A case's `example-functional-cases` ID is stored as the label `source:<id>`, and
> "already added" is confirmed by **exact** label match because QC-Link's `labels` filter is a substring
> match. Per-token rate limit (300/min, **raised to 1000/min** by backend#705 / 124 AC-11.3 on 2026-11-02 — a QC-Link not yet updated still enforces 300) makes a case add (~3 requests) top out near 330 cases a minute (100 at 300/min); the
> corpus-scale idempotent push (a backend sync endpoint, `BRD-INTEG-2.2.1/.2`) is the **next increment**, as
> are test plans, automation, evidence and defects. Walked live on local `example-local` (INLOC).
>
> **Cycle status — feature `129-mcp-cycle-status` (2026-11-03, #40, spec 0.2.0 Approved)** — the write group is
> now **six tools** (`src/tools/cycleStatusWrites.ts`; **seven** since amendment 0.4.0): `update_test_cycle_status` moves a cycle to `planned`,
> `in_progress`, `completed`, `cancelled` or `closed`, and **refuses a closed cycle by name before sending
> anything** — QC-Link's API does not refuse it (that rule is web-app-only; backend#707), so the tool holds it
> to match the browser. `duplicate_test_cycle` clones a cycle's cases (each once) and configurations into a new
> planned cycle; the caller **must name the copy for the task it is carrying out**. The web app's
> `iteration + 1` on reopening is not sent — the API reads no such field — and the answer reports the iteration
> as QC-Link holds it. `closed` is stored by QC-Link but missing from its declared status list. Nothing deletes
> (deleting test cases was deferred by the owner on 2026-11-03). **Amendment 0.3.0 (#42, owner ruling
> 2026-11-03): the results of a closed cycle can never be changed** — `record_test_results` reads the cycle first and
> refuses a closed one before sending anything (QC-Link does not refuse it yet; backend 130 FR-7 will), and
> **duplicating a closed cycle is allowed** (the web app hides Duplicate on a closed cycle today; frontend 130 FR-5
> brings it in line). To run cases again: reopen an open cycle, duplicate a closed one, or duplicate an open one. **Amendment 0.4.0 (#44):** `duplicate_test_cycle` takes optional `testCaseKeys` (copy only those cases), and a seventh tool, `update_test_cycle_cases` (`src/tools/cycleCaseWrites.ts`), adds cases to and *drops* cases from an open cycle — it refuses a closed cycle, never drops a case that already has a result (the API would silently drop a manual result with its case), and previews dropping more than one. Its parameters say `drop`, not `remove`, because a guard test keeps delete/remove words out of every write tool's schema. Next: backend#707 (bump iteration, declare
> `closed`, enforce it server-side), then a small frontend clean-up.
>
> **Case sync — feature `131-mcp-case-sync` (2026-11-04, #48, spec 0.1.3 Approved; merged as #49, `ce77e35`)** — from the functional-cases repo's
> first real use. **Reads:** `get_test_case` returns the case as its author wrote it (source ID, labels, preconditions, automation status, full
> folder path, version, custom values by name, linked issues) and reads by `sourceId`; `list_test_cases` filters by exact `sourceId`, `sourceIdPrefix`
> or `label` (QC-Link's label filter is a substring match, so exactness is confirmed here) and every row shows source ID, labels and folder path;
> a new read tool `list_custom_fields` makes **15 read tools — the cap, so later reads go through `qc_link_read`**. **Writes** (now **eleven**):
> `update_test_case` moves a case (`folderPath`/`folderId`) and sets `customProperties` (merged, because QC-Link replaces the whole object and
> stores unknown keys silently); `define_custom_field` (Project Admin; never edits); `link_test_case_requirements` and `link_test_case_issues`
> (`add`/`drop`, read back because QC-Link answers 200 when it skipped an id); `sync_test_cases` (≤100 cases, upsert by source ID, preview above
> 50 writes, folders once per path, halts on a refusal that would meet every case). No backend change. Shared code: `src/tools/caseSupport.ts`
> (`diffCase`, `findBySource`, `ensureFolderPath`, `locateCase`), `caseReads.ts`, `caseLinks.ts`, `customFields.ts`, `syncTestCases.ts`. Requirement
> rows carry no key, so `PROJ-R12` is resolved from `requirementNumber`. A 100-row case list can exceed the 25,000-character response bound
> (pages up to about 85 rows fit; truncation is announced). Walked live on local QC-Link 2.22 (project W131): 100 cases in 1.6 s, a re-run all unchanged in 0.4 s.
> **Backend 132 (merged 2026-11-04, API contract 2.23, qc-link-backend#718)** fixed the QC-Link gaps this feature worked around — link routes report `linked`/`unlinked`/`skipped`, a case update takes `customPropertiesPatch`, the case read carries `issues`, `GET /issues` takes `testCaseId`. **This server does not use them yet** (it still verifies by re-reading, merges custom values itself and scans issues); adopting them behind a contract gate is #50. `NEWEST_USED_CONTRACT` is unchanged.
>
> **Install path (2026-11-02, #34). Superseded 2026-12-02: the package is now on npm (`npx -y qc-link-mcp`) and the repo is public. Earlier ruling 2026-11-04: no npm publish and no public
> repository; QAs clone this repo and use it with `example-functional-cases`. Publishing is to be reconsidered only if
> the server is expanded to other projects.** QAs clone the
> repo and run `npm run setup` (install, build via the `prepare` script, `npm link`, prints the `claude mcp add`
> line); `npm run update` is `git pull --ff-only && npm ci`. The Acme instance is the **dev** QC-Link:
> web `https://qc-link.example.com`, API host `https://api.your-qc-link.example.com` (contract 2.21 at the time
> of writing), configured with `QC_LINK_URL`. `scripts/setup.sh` never escalates: if `npm link` cannot write the
> global prefix it prints the absolute-path form instead.
>
> **Contract 2.21 alignment (2026-11-02, qc-link-mcp#32, spec 0.2.0)** — an audit against backend `main`
> (contract **2.21**) found three read-surface gaps, fixed under FR-5/FR-6: `get_test_cycle` reported a
> tally of execution rows, which double-counts a case with a manual and an automated result (contract 2.8
> counts a case once) — it now reports the cycle's own totals (`countsBasis: cycle_totals`) and each
> execution's `effectiveStatus`, `disagreeing` and `origin`; `get_test_case` reads by `key` (contract 2.9,
> exactly one of key/id); `list_test_cases` takes `hideDeprecated` (2.18). Both new inputs are gated by
> `CONTRACT_FEATURES` (`testCaseByKey`, `testCaseHideDeprecated`) and refused by name below that minor,
> and `NEWEST_USED_CONTRACT` is now 2.18. The tool count is unchanged (14, cap 15). Reachable only through
> `qc_link_read`, still: result runs, case versions, the traceability matrix, milestones, automation.
> Package metadata and `.github/workflows/publish.yaml` (trusted publishing) are in and **unused**: the first publish is
> **not planned** (owner ruling 2026-11-04).
>
> **Token handling — feature `124-pat-token-handling` merged 2026-10-26** (PRs #22–#29; code in
> #24–#26): token shape check, `QC_LINK_URL` with `/.well-known/qc-link.json` discovery, token-aware
> refusals with bounded 429 retry, startup introspection with an expiry warning, and a write guard
> (`requireWritePermission`, which refuses a read-only token and adds no write method to the client).
> Docs and gate 8 evidence landed in #27–#29. Its `tasks.md` boxes were not yet ticked when this was
> written, though every task is tagged on a merged commit.
>
> **Backend since #11** — QC-Link's API contract (`GET /api/version`) is **1.3** on backend `main`:
> 1.1 added `search` on the requirement list (#496 / PR #504), 1.2 added `statusCategory` on the issue
> list (#495 / PR #506), 1.3 added requirement attachments (#507 / PR #516, unused here). Those two
> filters were 106's last recorded gaps (FR-4 search, FR-8 AC-8.1's requirements leg, FR-7 AC-7.3).
> Adopting them was #12, merged as #18 (2026-10-22):
> each filter is sent only when QC-Link reports the contract minor that introduced it, because an
> older same-major QC-Link silently ignores it. The profile also reports
> `personalAccessTokenIssuedAt` now (#500 / PR #503). **Candidate, not built**: backend #529 / #532
> (feature 112) added automation batch and run-status reads, and a rerun — a run-status read tool
> could follow under FR-6; the rerun is a write.
>
> **Contract 2.0 (as of 2026-10-22)** — backend `main` is on **1.4** (`requirementNumber`, #305), and
> the owner approved a bump to **2.0** (backend #286, `chore/286-api-contract-2-0`) for four breaking
> changes: no `value` on `VALIDATION_ERROR` entries (#555), Viewer automation trigger → 403 (#518),
> refused install callback → 302 (#533), inactive sign-in → 401 (#517). Audited: no tool reads any of
> them. The handshake (`src/client/version.ts`) therefore accepts **`SUPPORTED_MAJORS = [1, 2]`** and
> refuses any other major; the client sends `redirect: 'manual'` and reports a 3xx as `redirected`
> rather than following it with the token. **Add a major to that list only after auditing every tool
> against what it broke.** Every 1.x feature is present in 2.x — a per-feature minor check (#12's
> `CONTRACT_FEATURES`) must treat any later major as having it.
>
> **BRD status (as of 2026-10-22, owner ruling 2026-10-22 (in session))** — `BRD-INTEG-2` **1.3.0**: §2.1 and §2.3–§2.7
> Approved, and the §2.2 amendment (§3.1, `BRD-INTEG-2.2.1`–`2.2.10`, the `example-functional-cases`
> push/cycle/results workflow, sequenced as §11 W0–W5) is now **Approved** too — the owner confirmed
> **D-W3** (refuse `blocked` by name), **D-W4** (evidence as a link; attachments W2), **D-W5** (the
> QC-Link edit wins unless the preview names the conflict and the user opts in) and **D-W6** (defect
> link now; `create_defect` W2). **Sequencing is unchanged (D-W1)**: W0/W1 start only after features
> 122 and 108 FE are complete, and write tools ship **off by default** behind an explicit opt-in until
> `BRD-INTEG-7`'s read-write PAT scope exists. `BRD-INTEG-7` **1.3.0, Approved**: every decision settled
> — D-4 (legacy `qclp_` 90-day tail), D-5 (Company Admin list/revoke/policy), **D-7 licence MIT**
> (`LICENSE` added, `package.json` `"license": "MIT"`), D-8 (one process per instance, `--profile`),
> D-9 (publish once, after P3) and D-11 (release tracking: **#15**). It carries npm publishing
> (unscoped `qc-link-mcp`, public npmjs, provenance) — the vehicle for `T5.3`, which is now **not pursued**: **owner
> ruling 2026-11-04 — publishing to npm and making the repository public are not needed for Acme** (clone and link
> instead; revisit if the server is expanded to other projects). Nothing has been published, and it is still never
> done from a session.
