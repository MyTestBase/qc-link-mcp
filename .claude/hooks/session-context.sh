#!/usr/bin/env bash
# SessionStart: inject the live SDD state for this repo — branch posture, the feature the branch
# resolves to, its spec version/status, nine-gate progress, blocked tasks, the sibling repo and the
# board card.
#
# Status is derived from tasks.md, never asserted (constitution Principle VIII). Paths come from
# .specify/scripts/bash/common.sh so this hook, /speckit.* and /qc-gate all agree on where the
# active feature lives — including the SPECIFY_FEATURE_DIRECTORY override. Nothing here globs specs/
# on its own.
set -uo pipefail
cat >/dev/null 2>&1 || true

ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
cd "$ROOT" 2>/dev/null || true

COMMON="$ROOT/.specify/scripts/bash/common.sh"
GATES="spec impl unit integration bdd k6 e2e live deploy"
BOARD=45
OWNER=innago-property-management

out=""
add() { out="${out}$1"$'\n'; }

# --- resolve the feature through common.sh --------------------------------
# get_feature_paths exits 1 when a prefix is ambiguous, so it runs in a subshell: a session must
# still start when specs/ is in a bad state.
REPO_ROOT=""; CURRENT_BRANCH=""; FEATURE_DIR=""
if [ -f "$COMMON" ]; then
  # shellcheck source=../../.specify/scripts/bash/common.sh
  . "$COMMON" 2>/dev/null || true
  fp=$(get_feature_paths >/dev/null 2>&1 && printf '%s\n%s\n%s\n' \
        "$REPO_ROOT" "$CURRENT_BRANCH" "$FEATURE_DIR")
  if [ -n "$fp" ]; then
    REPO_ROOT=$(printf '%s' "$fp" | sed -n 1p)
    CURRENT_BRANCH=$(printf '%s' "$fp" | sed -n 2p)
    FEATURE_DIR=$(printf '%s' "$fp" | sed -n 3p)
  fi
fi
[ -n "$REPO_ROOT" ] || REPO_ROOT="$ROOT"
[ -n "$CURRENT_BRANCH" ] || CURRENT_BRANCH=$(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)

# --- 1. repo, branch, working tree ----------------------------------------
case "$CURRENT_BRANCH" in
  main|master) flag=" [PROTECTED — guard-branch.sh will deny a commit or push here]" ;;
  *)           flag="" ;;
esac
dirty=$(git -C "$REPO_ROOT" status --porcelain 2>/dev/null | wc -l | tr -d ' ')
add "$(basename "$REPO_ROOT"): ${CURRENT_BRANCH}${flag}, ${dirty:-0} uncommitted file(s)"

# --- 2. the feature this branch resolves to -------------------------------
if [ -n "$FEATURE_DIR" ] && [ -d "$FEATURE_DIR" ]; then
  rel_feature="${FEATURE_DIR#"$REPO_ROOT"/}"
  spec="$FEATURE_DIR/spec.md"
  tasks="$FEATURE_DIR/tasks.md"
  if [ -f "$spec" ]; then
    sv=$(sed -n 's/^version:[[:space:]]*//p' "$spec" | head -1 | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//')
    ss=$(sed -n 's/^status:[[:space:]]*//p' "$spec" | head -1 | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//')
    add "Feature: ${rel_feature} — spec v${sv:-?}, status: ${ss:-unset}"
    case "$ss" in
      Approved|Implemented) : ;;
      *) add "  Implementation is BLOCKED until a human sets status: Approved (Principle III); guard-spec.sh denies edits under src/." ;;
    esac
  else
    add "Feature: ${rel_feature} — no spec.md yet. Write it before any code (Principle I)."
  fi

  # --- 3. nine-gate progress, counted from tasks.md -----------------------
  if [ -f "$tasks" ]; then
    ntasks=$(grep -cE '^[[:space:]]*-[[:space:]]*\[[ x~!]\][[:space:]]*\*\*T[0-9]' "$tasks" 2>/dev/null || true)
    add "Gates across ${ntasks:-0} task(s) in ${tasks#"$REPO_ROOT"/}  (x done · ~ n/a · ! blocked · space pending):"
    for g in $GATES; do
      gx=$(grep -o "\[x\] $g\b" "$tasks" 2>/dev/null | wc -l | tr -d ' ')
      gn=$(grep -o "\[~\] $g\b" "$tasks" 2>/dev/null | wc -l | tr -d ' ')
      gb=$(grep -o "\[!\] $g\b" "$tasks" 2>/dev/null | wc -l | tr -d ' ')
      gp=$(grep -o "\[ \] $g\b" "$tasks" 2>/dev/null | wc -l | tr -d ' ')
      add "  ${g}: ${gx:-0}x ${gn:-0}~ ${gb:-0}! ${gp:-0} pending"
    done

    # --- 4. blocked tasks — a [!] needs a human; a loop would skip it forever
    blocked=$(grep -nE '^[[:space:]]*-[[:space:]]*\[!\]' "$tasks" 2>/dev/null | head -10)
    if [ -n "$blocked" ]; then
      add "BLOCKED tasks — need a human, never silently retried:"
      # A here-string keeps the loop in this shell, so `add` actually appends (bash 3.2: a pipe
      # would run the loop in a subshell and every line would be lost).
      while IFS= read -r line; do
        [ -n "$line" ] && add "  $line"
      done <<< "$blocked"
    fi
  else
    add "No tasks.md in ${rel_feature} — run /speckit.tasks to derive it from plan.md."
  fi
else
  add "Branch resolves to no feature folder. This is chore/scaffolding work: guard-spec.sh allows edits under src/, and no gate state applies."
fi

# --- 5. peer repos --------------------------------------------------------
# One business feature carries the same NNN in every QC-Link repo it touches (Principle II). Peers
# are DISCOVERED, not named: any sibling `qc-link-*` directory that is a git repo. A workspace with
# only this clone is normal — a solo checkout — not an error.
peer_found=0
for PEER in "$(dirname "$REPO_ROOT")"/qc-link-*; do
  [ -d "$PEER" ] || continue
  [ "$(cd "$PEER" && pwd -P)" != "$(cd "$REPO_ROOT" && pwd -P)" ] || continue
  [ -e "$PEER/.git" ] || continue
  peer_found=1
  PEER_NAME=$(basename "$PEER")
  pb=$(git -C "$PEER" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
  peer_note="Peer ${PEER_NAME}: ${pb}"
  if [ -n "$FEATURE_DIR" ] && [ -d "$FEATURE_DIR" ]; then
    fname=$(basename "$FEATURE_DIR")
    prefix=$(printf '%s' "$fname" | sed -n 's/^\([0-9][0-9][0-9]*\)-.*/\1/p')
    if [ -n "$prefix" ]; then
      smatch=$(ls -d "$PEER/specs/$prefix"-*/ 2>/dev/null | head -1)
      if [ -n "$smatch" ]; then
        peer_note="${peer_note} — matching feature specs/$(basename "${smatch%/}")/ exists"
      else
        peer_note="${peer_note} — no specs/${prefix}-*/ there. Cross-repo work needs the pair; a single-repo feature leaves sibling_* null."
      fi
    fi
  fi
  add "$peer_note"
done
[ "$peer_found" -eq 1 ] || add "No peer qc-link-* repos reachable beside this one — cross-repo checks unavailable."

# --- 6. board 45 snapshot -------------------------------------------------
# Best-effort: any failure is silent. No shell `timeout` — macOS has none, and .claude/settings.json
# caps this hook, which the harness enforces.
board=$(gh project item-list "$BOARD" --owner "$OWNER" --limit 100 --format json 2>/dev/null \
  | jq -r '[.items[].status // "no status"] | group_by(.) | map("\(.[0]) \(length)") | join(" · ")' 2>/dev/null)
[ -n "$board" ] && [ "$board" != "null" ] && add "Board ${BOARD}: ${board}"

jq -nc --arg ctx "$out" '{
  hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: $ctx },
  suppressOutput: true
}'
