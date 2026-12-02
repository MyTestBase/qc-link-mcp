#!/usr/bin/env bash
# PreToolUse/Edit|Write — constitution Principle III: no implementation before the spec is Approved.
#
# Denies edits under src/ when the current branch resolves to a feature folder whose spec is not
# Approved — including the case where that folder holds no spec.md at all, which is the strongest
# form of not-Approved (Principle I: code with no FR-* behind it is unauthorized scope).
#
# When no feature folder resolves — a chore branch, scaffolding, config — it allows silently, so
# ordinary maintenance is never blocked by a rule about feature work. That distinction is
# deliberate: no folder means the feature does not exist yet (or the branch number is incidental);
# a folder with no spec means someone started a feature and began coding before writing its
# contract. Only the second is a violation.
set -uo pipefail

payload=$(cat 2>/dev/null) || exit 0
command -v jq >/dev/null 2>&1 || exit 0

path=$(printf '%s' "$payload" | jq -r '.tool_input.file_path // ""')
[ -n "$path" ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$PWD}"
rel="${path#"$root"/}"

# Only production source is gated. Specs, tests, config and docs are how you get to Approved.
case "$rel" in
  src/*) : ;;
  *) exit 0 ;;
esac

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

branch=$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null) || exit 0
slug="${branch##*/}"
[[ "$slug" =~ ^([0-9]{3,})- ]] || exit 0          # not a feature branch — chore work, allow

fdir=$(ls -d "$root/specs/${BASH_REMATCH[1]}"-*/ 2>/dev/null | head -1)
[ -n "$fdir" ] || exit 0                           # numbered branch, no folder yet — allow

spec="${fdir}spec.md"
if [ ! -f "$spec" ]; then
  deny "Blocked by the SDD constitution (Principle I): ${fdir#"$root"/} exists but contains no \`spec.md\`, so this code traces to no requirement and is unauthorized scope. Write the spec and have a human approve it before editing src/."
fi

status=$(sed -n 's/^status:[[:space:]]*//p' "$spec" | head -1 | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//')
case "$status" in
  Approved|Implemented) exit 0 ;;
esac

deny "Blocked by the SDD constitution (Principle III): ${spec#"$root"/} is \`status: $status\`, and implementation may not begin before \`Approved\`. Finish the spec and have it approved, or work on a branch with no feature number if this is chore work."
