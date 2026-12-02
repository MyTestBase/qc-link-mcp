---
description: Create or update the feature's GitHub tracking issue in qc-link-backend from its tasks.md, add it to board 45, and move it through Backlog to Ready.
---

## User Input

```text
$ARGUMENTS
```

You **MUST** consider the user input before proceeding (if not empty).

## Outline

Uses the `gh` CLI — there is no GitHub MCP server configured for this repo. The full lifecycle,
board identifiers and body format live in the [`qc-issue`](../skills/qc-issue/SKILL.md) skill;
follow it rather than improvising here.

1. Run `.specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks` from the
   repo root and parse `FEATURE_DIR` and `AVAILABLE_DOCS`. All paths must be absolute.

2. Read `FEATURE_DIR/tasks.md` and `FEATURE_DIR/spec.md`.

3. Confirm the remote is this repository:

   ```bash
   git config --get remote.origin.url    # must resolve to innago-property-management/qc-link-backend
   ```

   > [!CAUTION]
   > ONLY PROCEED IF THE REMOTE IS `innago-property-management/qc-link-backend`. Never create issues
   > in another repository.

4. **One issue per feature in this repo** ([`qc-issue`](../skills/qc-issue/SKILL.md) — "Issue
   granularity") — not one per task and not one per phase. `tasks.md`'s nine-gate checklist is what
   tracks task-level progress inside that single issue; do not fragment it into a wall of one-line
   issues. Use a parent issue with sub-issues only when the feature is genuinely large enough that
   sub-issues help a reviewer, and even then there is still exactly one **feature** issue in this
   repo — a cross-repo feature's *other* half is the sibling issue in `qc-link-frontend`, referenced
   in the `## Sibling` section, not a sub-issue of this one.

5. **Show the user the planned issue before creating it** — title, the requirements and tasks it
   covers, labels — and get confirmation. Creating an issue is visible to anyone watching the repo.

6. Create it:

   ```bash
   gh issue create --repo innago-property-management/qc-link-backend \
     --title "<type>: <what changes>" --body-file <file> --assignee vishaltyagi-tz \
     --label "enhancement,status:ready,feature:<NNN>-<slug>"

   gh project item-add 45 --owner innago-property-management --url <issue-url>
   ```

   The body must carry the required sections from `qc-issue`: Requirement (BRD, FR/NFR, spec path,
   task ids), Scope, `## Sibling` (the frontend issue number, or "none — backend-only feature"),
   Acceptance criteria copied verbatim from the spec, and the **nine** Stage gates
   (`spec impl unit integration bdd k6 e2e live deploy`) with the same `[~]` N/A markings as
   `tasks.md` — including this repo's default `[~]` on `e2e` and the rule that `live` and `deploy`
   may never be `[~]`.

7. **Post the implementation plan as a comment**, then move the card `Backlog → Ready`. Resolve the
   board's current option id the way [`qc-issue`](../skills/qc-issue/SKILL.md) documents — do not
   hardcode an id here, since `updateProjectV2Field` regenerates every option id whenever the field's
   options change:

   ```bash
   gh project field-list 45 --owner innago-property-management --format json \
     | jq -r '.fields[] | select(.name=="Status") | .options[] | "\(.id)  \(.name)"'
   ```

   An issue with no plan comment stays in `Backlog` — never skip this.

8. Report: the issue number, title, requirements and tasks it covers, board status, and (for a
   cross-repo feature) whether the sibling issue in `qc-link-frontend` already exists to cross-link,
   or still needs to be created from that repo's own session.
