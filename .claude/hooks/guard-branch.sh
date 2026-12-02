#!/usr/bin/env bash
# PreToolUse/Bash guard for .specify/memory/constitution.md: never commit or push to main/master.
# Reads the hook payload on stdin; denies the call when the target is a protected branch.
set -uo pipefail

payload=$(cat)
cmd=$(printf '%s' "$payload" | jq -r '.tool_input.command // ""')

# Only interested in git push / git commit (the subcommand may follow flags like -C <dir>)
if ! printf '%s' "$cmd" | grep -Eq '(^|[;&|[:space:]])git([[:space:]]+-[^[:space:]]+([[:space:]]+[^[:space:]]+)?)*[[:space:]]+(push|commit)([[:space:]]|$)'; then
  exit 0
fi

deny() {
  jq -nc --arg r "$1" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: $r
    }
  }'
  exit 0
}

# Resolve the repo the command targets: an explicit `-C <dir>`/`cd <dir>` if present, else cwd.
dir=$(printf '%s' "$cmd" | sed -n 's/.*git -C \([^ ]*\).*/\1/p' | head -1)
[ -z "$dir" ] && dir=$(printf '%s' "$cmd" | sed -n 's/^[[:space:]]*cd \([^ &;|]*\).*/\1/p' | head -1)
[ -z "$dir" ] && dir="$PWD"

branch=$(git -C "$dir" rev-parse --abbrev-ref HEAD 2>/dev/null) || exit 0

# An explicit refspec in the command wins over the checked-out branch.
# Tokenize rather than regex: `git -C <dir> push <remote> <refspec>` has variable leading flags.
target="$branch"
is_push=0
read -ra toks <<< "$cmd"
seen_push=0
positional=()
for t in "${toks[@]}"; do
  if [ "$seen_push" -eq 1 ]; then
    case "$t" in -*) continue ;; esac
    positional+=("$t")
  elif [ "$t" = "push" ]; then
    seen_push=1; is_push=1
  fi
done
# positional = (<remote> <refspec> ...); the refspec is the second one when present.
if [ "$is_push" -eq 1 ] && [ "${#positional[@]}" -ge 2 ]; then
  target="${positional[1]}"
fi

# `HEAD` means the checked-out branch; `src:dst` pushes to dst.
[ "$target" = "HEAD" ] && target="$branch"
case "$target" in
  *:*) target="${target##*:}" ;;
esac

case "$target" in
  main|master|HEAD:main|HEAD:master|refs/heads/main|refs/heads/master)
    deny "Blocked by the SDD constitution (.specify/memory/constitution.md — Task DoD: work is committed on a feature branch): '$target' is a protected branch in $(basename "$dir"). Create one first: git -C $dir checkout -b <type>/<NNN>-<slug>"
    ;;
esac

exit 0
