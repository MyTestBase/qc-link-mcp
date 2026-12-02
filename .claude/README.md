# `.claude/` — the SDD toolchain in this repo

This directory carries `qc-link-mcp`'s Spec-Driven Development toolchain: the Spec Kit commands,
the `qc-*` skills, the subagents, and the hooks that enforce the contract.

It lives **in the repo**, not in a developer's workspace. There is exactly **one layout** — this repo
root — and every path in every hook, skill and script resolves from it. A lone clone runs the whole
flow; nothing here needs a surrounding workspace.

**The SDD contract is [`.specify/memory/constitution.md`](../.specify/memory/constitution.md).** That
file says what makes an artifact valid and what counts as evidence. Everything in this directory is
the machinery that carries it out; where the two disagree, the constitution wins.

## Contents

| Path | Role |
|---|---|
| `commands/speckit.*.md` | 9 Spec Kit commands: `constitution`, `specify`, `clarify`, `plan`, `tasks`, `checklist`, `analyze`, `taskstoissues`, `implement`. |
| `skills/qc-*/` | 7 skills: `qc-brd`, `qc-functional`, `qc-dispatch`, `qc-issue`, `qc-gate`, `qc-gitflow`, `qc-status`. |
| `agents/` | 5 subagents: `product-owner`, `architect`, `spec-author`, `coder`, `sdet-reviewer`. |
| `hooks/` | 4 hooks (below), plus `hooks/tests/guard-spec.test.sh`. |
| `settings.json` | Hook wiring and repo-local Claude Code settings. |
| `state/` | **gitignored.** Machine-local scratch state. |

`designer` is the sixth role and exists **only in `qc-link-backend`**, which owns the UI surface.
Its absence here is deliberate.

## Hooks

| Hook | Event | Behaviour |
|---|---|---|
| `session-context.sh` | SessionStart | Resolves the active feature from the branch's `<NNN>` prefix and prints the spec version and status, the nine-gate progress table, `[!]` blocked tasks, the sibling repo's branch and issue, and the board card. |
| `guard-branch.sh` | PreToolUse (Bash) | **Hard deny** on `git commit` / `git push` targeting `main` or `master`. Handles `-C <dir>`, `HEAD:main` and `src:dst` refspecs. Do not work around it. |
| `guard-spec.sh` | PreToolUse (Edit/Write) | Denies edits under `src/` when the branch resolves to a feature folder whose `spec.md` is not `Approved`. When no feature folder resolves — chores, scaffolding, config — it **warns and allows**, so ordinary maintenance is never blocked. |
| `remind-gates.sh` | PreToolUse (Bash) | Advisory on commit/push: the gate-8 checklist, the count of unticked gates in `tasks.md`, and a non-`Approved` spec status. Never denies. |

## The sibling repo carries a parallel copy

`qc-link-backend` has its own `.specify/` and its own `.claude/`, deliberately parallel to these.
The two constitutions are kept identical except for three things — **gate applicability**,
**repo-specific names and paths**, and **rules that apply to only one stack or role**. Those are
deliberate differences, not drift: do not reconcile them.

**There is no sync script.** `qc-sync.sh` was deleted on purpose, along with `qc-paths.sh` and the
three-layout model they existed to support: a script that copies bytes between repos cannot tell a
deliberate difference from an accidental one, and the repos are self-governing now.

What replaces it is discipline plus one command. **`/speckit.constitution` amends both copies in the
same session** — that is the only guard against drift. An amendment that lands in one repo only is an
incomplete amendment, and the next cross-repo feature will trip over it. The same applies by hand to
a skill or agent change that is meant to be shared.

```bash
diff .specify/memory/constitution.md ../qc-link-backend/.specify/memory/constitution.md
```

Read that diff as a question, not as a defect list: every hunk is either one of the three deliberate
differences or an amendment that only half-landed.
