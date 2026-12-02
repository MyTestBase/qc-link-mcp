#!/usr/bin/env bash
# PreToolUse/Bash — advisory only. Never denies anything.
#
# Constitution Principle V makes live local validation mandatory before a commit or push. This hook
# does not enforce it — that is a judgement call, and guard-branch.sh already carries the one hard
# block this repo has. It surfaces the checklist at the moment it matters, plus anything
# mechanically checkable that is clearly missing.
set -uo pipefail

payload=$(cat 2>/dev/null) || exit 0
command -v jq >/dev/null 2>&1 || exit 0
cmd=$(printf '%s' "$payload" | jq -r '.tool_input.command // ""')

printf '%s' "$cmd" | grep -Eq '(^|[;&|[:space:]])git([[:space:]]+-[^[:space:]]+([[:space:]]+[^[:space:]]+)?)*[[:space:]]+(push|commit)([[:space:]]|$)' || exit 0

root="${CLAUDE_PROJECT_DIR:-$PWD}"
branch=$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)

notes=""
case "$branch" in
  main|master)
    notes="${notes}- On **$branch**. Feature work must be on \`<type>/<NNN>-<slug>\`; the branch guard will DENY a commit here."$'\n' ;;
esac

# Resolve the feature folder from the branch prefix, and report unfilled gates if it exists.
slug="${branch##*/}"
if [[ "$slug" =~ ^([0-9]{3,})- ]]; then
  fdir=$(ls -d "$root/specs/${BASH_REMATCH[1]}"-*/ 2>/dev/null | head -1)
  if [ -n "$fdir" ]; then
    tasks="${fdir}tasks.md"
    if [ -f "$tasks" ]; then
      # Gates 8 and 9 may never be [~] (Principle IV), so an unticked one is always real work left.
      open_live=$(grep -c '\[ \] live' "$tasks" 2>/dev/null || true); open_live=${open_live:-0}
      [ "${open_live:-0}" -gt 0 ] && notes="${notes}- ${open_live} task(s) still have an unticked **live** gate in ${tasks#"$root"/}."$'\n'
      open_deploy=$(grep -c '\[ \] deploy' "$tasks" 2>/dev/null || true); open_deploy=${open_deploy:-0}
      [ "${open_deploy:-0}" -gt 0 ] && notes="${notes}- ${open_deploy} task(s) still have an unticked **deploy** gate in ${tasks#"$root"/}."$'\n'
    fi
    spec="${fdir}spec.md"
    if [ -f "$spec" ]; then
      st=$(sed -n 's/^status:[[:space:]]*//p' "$spec" | head -1 | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//')
      case "$st" in
        Approved|Implemented|"") : ;;
        *) notes="${notes}- Spec status is \`$st\` — implementation requires \`Approved\` (Principle III)."$'\n' ;;
      esac
    fi
  fi
fi

ctx="SDD reminder before ${cmd:0:60}…
Nine gates, in order — spec · impl · unit · integration · bdd · k6 · e2e · live · deploy:
  1 spec         spec.md \`status: Approved\`, task cites >=1 FR-*
  2 impl         \`npm run build\` green; \`npm run lint\` green at \`--max-warnings 0\`.
                 This repo has NO lint baseline and must never acquire one — it started empty, so
                 a baseline would license new debt rather than pay down old debt.
  3 unit         \`npm run test:unit\` (vitest); titles cite the FR; >=80% coverage on changed files
  4 integration  \`npm run test:integration\` — tools driven against a REAL running QC-Link API
                 (start it in ../qc-link-backend), not against a mocked client
  5 bdd          Given/When/Then scenario citing the FR in manual_tests_bdd.md
  6 k6           [~] by default here (this server exposes no HTTP surface of its own) — reason still
                 written out. Not absolute: a tool that drives the API hard may still carry one.
  7 e2e          [~] ALWAYS here (qc-link-mcp has no UI and never will) — reason still written out
  8 live         Principle V, below. Never [~].
  9 deploy       here this means RELEASE: a tagged release, installed from the published artifact on
                 a machine that is not your working tree, smoke-checked through a real MCP client.
                 State the required QC-Link version when the change needs a new one. Never [~].
Gate 8 (live validation) is required before commit/push: the tool exercised THROUGH A REAL MCP
CLIENT against a running QC-Link, including one negative path, with the invocation and result
recorded on the task's evidence line and the GitHub issue. A unit test calling the handler directly
is NOT gate 8 — it skips the protocol layer and the tool schema, which is where this repo's bugs
live. The mandatory negative path here: a token whose role may not perform the action must produce
a SURFACED refusal, never an empty result (Principle VI).
Also due: \`npm run spec:validate\` clean, tasks.md evidence filled, issue moved to In review.
A gate that could not be run is [!] BLOCKED with the reason — never [~], and never \"passed\".
${notes}"

jq -nc --arg c "$ctx" '{hookSpecificOutput:{hookEventName:"PreToolUse", additionalContext:$c}}'
exit 0
