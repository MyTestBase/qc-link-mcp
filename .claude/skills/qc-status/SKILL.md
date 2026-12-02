---
name: qc-status
description: Report the real status of every feature under specs/ - derived from tasks.md checkboxes, not from any registry or board claim - and flag drift between tasks, spec status, GitHub issues, board 45 and the sibling repo. Use when asked what is in flight, what is blocked, what is next, where things stand, or whether the board is accurate.
---

# qc-status — derived status, not asserted status

A feature's real status is computed from its `tasks.md` checkboxes
([.specify/memory/constitution.md](../../../.specify/memory/constitution.md) Principle VIII). Any
board card, label or summary that disagrees is **wrong in the view**, not in the tasks.

```
no [x]                     → new
some [x]                   → in_progress
all applicable gates [x]   → complete
any [!]                    → blocked, needs a human
```

## Gather

Per-feature checkbox counts, in this repo:

```bash
for f in specs/[0-9]*/; do
  echo "=== $(basename "$f")"
  sed -n 's/^status:[[:space:]]*/  spec status: /p'  "$f/spec.md" 2>/dev/null | head -1
  sed -n 's/^version:[[:space:]]*/  spec version: /p' "$f/spec.md" 2>/dev/null | head -1
  sed -n 's/^sibling_repo:[[:space:]]*/  sibling: /p'  "$f/spec.md" 2>/dev/null | head -1
  if [ -f "$f/tasks.md" ]; then
    printf '  tasks: %s done / %s total, %s blocked\n' \
      "$(grep -c '^[[:space:]]*-[[:space:]]*\[x\]' "$f/tasks.md")" \
      "$(grep -c '^[[:space:]]*-[[:space:]]*\[[ x~!]\]' "$f/tasks.md")" \
      "$(grep -c '^[[:space:]]*-[[:space:]]*\[!\]' "$f/tasks.md")"
    grep -m1 '^[[:space:]]*-[[:space:]]*\[ \][[:space:]]*\*\*T' "$f/tasks.md" | sed 's/^/  next: /'
  else
    echo "  tasks: none — run /speckit.tasks"
  fi
done
```

GitHub issues and board 45 (identifiers resolved once in [`/qc-issue`](../qc-issue/SKILL.md) — reuse
them rather than re-deriving):

```bash
gh issue list --repo innago-property-management/qc-link-mcp --state open \
  --json number,title,labels --jq '.[] | "\(.number)  \([.labels[].name] | join(","))  \(.title)"'

gh project item-list 45 --owner innago-property-management --limit 200 --format json \
  | jq -r '.items[] | "\(.repository // "-")#\(.content.number // "-")  [\(.status // "no status")]  \(.title)"'
```

**The sibling repo's matching feature folder**, for any feature whose spec carries `sibling_repo:
qc-link-backend`:

```bash
sed -n 's/^sibling_spec:[[:space:]]*/  /p' specs/<NNN>-<slug>/spec.md
cat ../qc-link-backend/specs/<NNN>-<slug>/spec.md 2>/dev/null | sed -n 's/^status:/  frontend status:/p;s/^version:/  frontend version:/p' | head -2
```

If the sibling path does not resolve (the frontend repo is not cloned alongside, or the folder does
not exist there), say so — it is either an unreachable sibling or a `sibling_spec` pointing at
nothing, and `spec:validate` should already be catching the latter.

## Derive

| Plan state | True status |
|---|---|
| no `[x]` | `new` |
| some `[x]`, some `[ ]` | `in_progress` |
| no `[ ]` remaining (only `[x]`/`[~]`) | `complete` |
| any `[!]` | `blocked` |

## Report

1. **Table**: feature · spec status/version · tasks done/total · derived status · sibling (repo +
   its status, or "none") · issue · board card · next open task.
2. **Drift list** — every mismatch, stated as a defect in the view, with which side is right:
   - board card Status ≠ the issue's `status:*` label
   - either ≠ the status derived from `tasks.md`
   - a task `[x]` with an empty `evidence:` line (Principle IV — the most common way a plan starts
     lying)
   - a task with the `live` or `deploy` gate `[x]` but no live-validation / deploy evidence
     (Principle V / XII) — these two gates may never be `[~]` either, so a `[~]` on either is itself
     a defect
   - an `FR-*` in the spec that no task covers, or that no test cites (Principle I/II)
   - spec still `Draft`/`Review` while tasks are being ticked — implementation began before approval
   - a `sibling_spec` pointing at a path that does not exist on disk
   - the two repos' feature folders for the same `NNN` disagreeing on slug or on which requirements
     are cross-referenced
3. **Board 45 drift** — cards whose Status disagrees with the issue's label, open issues missing from
   the board, and cards sitting in `Backlog` with no implementation-plan comment.
4. **Blocked work** — every `[!]` task with its stated reason and what decision would clear it. A
   blocked task is the one thing an autonomous loop will skip past forever — surface it first, not
   last.
5. **Next action** — the single most useful next step, named concretely.

This skill only reports. Fixing `tasks.md` or the issue requires a human decision on which side was
wrong; state the drift and let the human act on it — or, once they have decided, `/qc-gate` to
re-run and re-record the gate evidence, and `/speckit.implement` (the `coder` agent) to close the
work the task is actually missing.
