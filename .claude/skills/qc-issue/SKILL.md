---
name: qc-issue
description: Manage the GitHub ticket lifecycle for qc-link-mcp - create a tracking issue before any code, post the implementation plan, move it through Backlog/Ready/In progress/In review/In QA/Done on project board 45, comment gate evidence, link the PR and close it. Use whenever the user says start working on, implement, build, add, fix, bug, broken, proceed with implementation, raise a ticket, update the ticket, move the card, or before writing any production code.
---

# qc-issue — the GitHub ticket workflow

Every code change is tracked by a GitHub issue, created **before** the code. The point is not
bookkeeping: the issue and its board card are the part of the artifact chain other people can see —
this repo's own SDD artifacts (`specs/<NNN>-<slug>/`) live only in the working tree until a PR
carries them out.

- **Repo**: `innago-property-management/qc-link-mcp`
- **Sibling repo**: `innago-property-management/qc-link-backend` — a feature spanning both gets a
  paired issue there; see "Issue granularity" below.
- **Board**: [board 45](https://github.com/orgs/innago-property-management/projects/45/views/1) — org
  `innago-property-management`, project number `45`. **Both repos' issues live on this one board.**

## Trigger phrases — hard stops

Act on these **before touching a file**:

| The user says… | Required action first |
|---|---|
| "start working on", "implement", "build", "add", "create spec for" | Locate or write the spec, **then create the issue**, then code |
| "proceed with implementation", "start coding", "build it out" | Move the issue to **In progress**, then code |
| "fix", "bug", "broken", "not working" | Create a `bug`-labelled issue first, then diagnose |

If a change is genuinely trivial (a typo, a comment), say so and **ask** whether to skip the issue
rather than skipping it silently. Otherwise, issues are created and updated in the flow **without
asking first**.

## Issue granularity

**One issue per feature per repo** — not one per task, and not one shared issue for a cross-repo
feature. A feature with a half in each repo produces a **pair** of issues, each carrying a `##
Sibling` section naming the other:

```markdown
## Sibling
qc-link-backend#71
```

Tasks are tracked inside each issue by the nine-gate checklist and by per-gate comments, not by
further sub-issues, unless the feature is large enough that sub-issues genuinely help — then use a
parent issue with sub-issues rather than several unrelated ones.

Every issue is created with `--assignee vishaltyagi-tz`.

## Board identifiers

Resolved once against the live board on 2026-09-15 — do not re-derive them:

| Thing | Value |
|---|---|
| Project number / owner | `45` / `innago-property-management` |
| Project node id | `PVT_kwDOC5ScIs4Bh-Q7` |
| `Status` field id | `PVTSSF_lADOC5ScIs4Bh-Q7zhg378s` |
| Option `Backlog` | `be901342` |
| Option `Ready` | `40053f44` |
| Option `In progress` | `ed19c40c` |
| Option `In review` | `865835c9` |
| Option `In QA` | `2204de4a` |
| Option `Done` | `bb38efc9` |

> ⚠️ **Option ids regenerate whenever the option set is edited.** `updateProjectV2Field` *replaces*
> the option list rather than appending, so every id changes — including ones that kept their name.
> After any change to a board field's options, re-read and update this table:
> ```bash
> gh project field-list 45 --owner innago-property-management --format json \
>   | jq -r '.fields[] | select(.name=="Status") | .options[] | "\(.id)  \(.name)"'
> ```
> Never carry an id forward assuming it survived.

## Lifecycle — six states, each with a required action

Status is carried by a `status:*` label on the issue **and** the card's Status on the board. Exactly
one label at a time, and the two must always agree. There is deliberately **no `status:done` label**
— state 6 closes the issue instead.

| # | State | Board Status | Label | When | Required action |
|---|---|---|---|---|---|
| 1 | Created | `Backlog` | `status:ready` | Before any code | Issue exists, on board 45, assigned, linked to its spec and BRD |
| 2 | Planned | `Ready` | `status:ready` | Before any code | **Implementation plan posted as a comment**, card → `Ready` |
| 3 | In progress | `In progress` | `status:in-progress` | At the first code change | Move card, swap label |
| 4 | In review | `In review` | `status:in-review` | Gates 1–8 closed with evidence | Move card + post the `/qc-gate` table; comment the PR link after `gh pr create` |
| 5 | In QA | `In QA` | `status:in-qa` | After merge | **Gate 9 (deploy = release here)**: tagged release, installed from the published artifact off your working tree, smoke-checked through a real MCP client |
| 6 | Done | `Done` | — (closed) | QA verified | Close with a closure comment: what shipped, evidence, PR |

`Backlog → Ready` is not ceremony: an issue with no implementation-plan comment is a title, and a
reviewer cannot tell whether the work that arrived is the work that was intended. Posting the plan is
what moves it to `Ready`. **Never skip state 2.**

Never jump states, and never leave two `status:*` labels attached.

## Issue body — required content

```markdown
## Requirement
BRD: BRD-<AREA>-<n> · Requirements: FR-<n>, NFR-<n>
Spec: specs/<NNN>-<slug>/spec.md · Task(s): T<phase>.<n>

## Scope
What changes, and what does not change.

## Sibling
qc-link-backend#<n>   (or: none — backend-only feature)

## Acceptance criteria
Copied from the spec — the same wording, so review is against one text.
- [ ] AC-n.1: ...

## Stage gates
- [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [ ] k6 · [ ] e2e · [ ] live · [ ] deploy
(mark N/A gates with the reason, matching tasks.md)
```

## Labels

- **Status**: `status:ready` `status:in-progress` `status:in-review` `status:in-qa`
- **Type**: `enhancement` `bug` `documentation` `refactor` `test` (already exist)
- **Feature**: `feature:<NNN>-<slug>` — so one feature's issues are a single query

## Recipes

**Create (state 1 → 2)**

```bash
gh issue create --repo innago-property-management/qc-link-mcp \
  --title "<type>: <what changes>" --body-file /tmp/issue.md --assignee vishaltyagi-tz \
  --label "enhancement,status:ready,feature:<NNN>-<slug>"

gh project item-add 45 --owner innago-property-management --url <issue-url>

# post the implementation plan, then move Backlog -> Ready
gh issue comment <n> --repo innago-property-management/qc-link-mcp --body-file /tmp/plan.md
gh project item-edit --project-id PVT_kwDOC5ScIs4Bh-Q7 --id <item-id> \
  --field-id PVTSSF_lADOC5ScIs4Bh-Q7zhg378s --single-select-option-id 40053f44
```

Get `<item-id>` for an issue:
```bash
gh project item-list 45 --owner innago-property-management --limit 200 --format json \
  | jq -r '.items[] | select(.content.number==<n>) | .id'
```

**Start work (state 3)**

```bash
gh issue edit <n> --repo innago-property-management/qc-link-mcp \
  --add-label "status:in-progress" --remove-label "status:ready"
gh project item-edit --project-id PVT_kwDOC5ScIs4Bh-Q7 --id <item-id> \
  --field-id PVTSSF_lADOC5ScIs4Bh-Q7zhg378s --single-select-option-id ed19c40c
```
A card still in `Backlog` means the plan comment was never posted — go back and post it.

**Ready for review (state 4)**

```bash
gh issue comment <n> --repo innago-property-management/qc-link-mcp --body-file /tmp/gates.md   # the /qc-gate table
gh issue edit <n> --repo innago-property-management/qc-link-mcp \
  --add-label "status:in-review" --remove-label "status:in-progress"
gh project item-edit --project-id PVT_kwDOC5ScIs4Bh-Q7 --id <item-id> \
  --field-id PVTSSF_lADOC5ScIs4Bh-Q7zhg378s --single-select-option-id 865835c9

# PR opens automatically on push — see qc-gitflow — then link it
gh issue comment <n> --repo innago-property-management/qc-link-mcp --body "PR: <pr-url>"
```

**Merged and deployed (state 5)** — gate 9 evidence

```bash
gh issue comment <n> --repo innago-property-management/qc-link-mcp --body-file /tmp/deploy-evidence.md
gh issue edit <n> --repo innago-property-management/qc-link-mcp \
  --add-label "status:in-qa" --remove-label "status:in-review"
gh project item-edit --project-id PVT_kwDOC5ScIs4Bh-Q7 --id <item-id> \
  --field-id PVTSSF_lADOC5ScIs4Bh-Q7zhg378s --single-select-option-id 2204de4a
```

The release-evidence comment names: the release tag and version, where it was installed from and on what, the smoke check
run, and the runbook path used.

**Close (state 6)**

```bash
gh project item-edit --project-id PVT_kwDOC5ScIs4Bh-Q7 --id <item-id> \
  --field-id PVTSSF_lADOC5ScIs4Bh-Q7zhg378s --single-select-option-id bb38efc9
gh issue close <n> --repo innago-property-management/qc-link-mcp \
  --comment "<closure summary: what shipped, evidence, PR>"
```

## Progress cadence

An issue is updated **as work happens**, not reconstructed at the end:

- **Per gate closed** — comment which gate passed and its evidence: coverage number, test counts,
  k6 p95, the live-validation request/response, or the deploy evidence above.
- **Per task closed** on a multi-task issue — comment the task id and result.
- **On any blocker** — comment immediately with what is blocked and what decision is needed. A
  blocker found Monday and reported Friday cost four days.
- **On any spec change** — comment the classification, the version bump, and who signed off.
- **At minimum once per working session** that touched the issue.

Silence on an issue is a status report too, and it reports the wrong thing.

## Branch naming

See [`/qc-gitflow`](../qc-gitflow/SKILL.md) for branch, commit and PR conventions — they are one
shared reference, not duplicated here.

## Do not

- Do not create an issue **after** writing code and backdate the plan. The order is the point.
- Do not open a second issue for the same feature scope in this repo — search first
  (`gh issue list --repo innago-property-management/qc-link-mcp --label "feature:<NNN>-<slug>" --state all`),
  then extend the existing one.
- Do not close an issue whose gates are not actually closed, or whose PR is not merged.
- Do not put secrets, tokens, `.env` contents or customer data in an issue body or comment. Issues are
  org-visible; treat them as published.
- Do not leave an issue off board 45 — an issue not on the board is invisible to the team, which is
  the whole problem the board solves.
- Do not move a card without moving its label, or the reverse. They are one transition in two places.
- Do not invent a Status option id. The six in "Board identifiers" are the only ones that exist today.
- Do not invent a `status:done` label — it does not exist; closing the issue is state 6.
