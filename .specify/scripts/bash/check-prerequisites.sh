#!/usr/bin/env bash
# Consolidated prerequisite check for the SDD workflow.
#
# OPTIONS
#   --json           JSON output
#   --require-tasks  tasks.md must exist (implementation phase)
#   --include-tasks  list tasks.md in AVAILABLE_DOCS
#   --paths-only     print resolved paths, run no validation
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

JSON=false REQUIRE_TASKS=false INCLUDE_TASKS=false PATHS_ONLY=false
for a in "$@"; do
  case "$a" in
    --json) JSON=true ;;
    --require-tasks) REQUIRE_TASKS=true ;;
    --include-tasks) INCLUDE_TASKS=true ;;
    --paths-only) PATHS_ONLY=true ;;
    --help|-h) sed -n '2,10p' "$0"; exit 0 ;;
  esac
done

get_feature_paths

if $PATHS_ONLY; then
  if $JSON; then
    printf '{"REPO_ROOT":"%s","BRANCH":"%s","FEATURE_DIR":"%s","FEATURE_SPEC":"%s","IMPL_PLAN":"%s","TASKS":"%s"}\n' \
      "$REPO_ROOT" "$CURRENT_BRANCH" "$FEATURE_DIR" "$FEATURE_SPEC" "$IMPL_PLAN" "$TASKS"
  else
    echo "REPO_ROOT: $REPO_ROOT"; echo "BRANCH: $CURRENT_BRANCH"; echo "FEATURE_DIR: $FEATURE_DIR"
    echo "FEATURE_SPEC: $FEATURE_SPEC"; echo "IMPL_PLAN: $IMPL_PLAN"; echo "TASKS: $TASKS"
  fi
  exit 0
fi

check_feature_branch "$CURRENT_BRANCH" "$HAS_GIT" || exit 1

[ -d "$FEATURE_DIR" ] || { echo "ERROR: Feature directory not found: $FEATURE_DIR" >&2
  echo "Run /speckit.specify first to create the feature structure." >&2; exit 1; }
[ -f "$IMPL_PLAN" ] || { echo "ERROR: plan.md not found in $FEATURE_DIR" >&2
  echo "Run /speckit.plan first to create the implementation plan." >&2; exit 1; }
if $REQUIRE_TASKS && [ ! -f "$TASKS" ]; then
  echo "ERROR: tasks.md not found in $FEATURE_DIR" >&2
  echo "Run /speckit.tasks first to create the task list." >&2; exit 1
fi

docs=()
[ -f "$RESEARCH" ]   && docs+=("research.md")
[ -f "$DATA_MODEL" ] && docs+=("data-model.md")
[ -d "$CONTRACTS_DIR" ] && [ -n "$(ls -A "$CONTRACTS_DIR" 2>/dev/null)" ] && docs+=("contracts/")
[ -f "$QUICKSTART" ] && docs+=("quickstart.md")
[ -f "$BDD" ]        && docs+=("manual_tests_bdd.md")
$INCLUDE_TASKS && [ -f "$TASKS" ] && docs+=("tasks.md")

if $JSON; then
  printf '{"FEATURE_DIR":"%s","AVAILABLE_DOCS":[' "$FEATURE_DIR"
  for i in "${!docs[@]}"; do [ "$i" -gt 0 ] && printf ','; printf '"%s"' "${docs[$i]}"; done
  printf ']}\n'
else
  echo "FEATURE_DIR:$FEATURE_DIR"
  echo "AVAILABLE_DOCS:"
  check_file "$RESEARCH" "research.md"
  check_file "$DATA_MODEL" "data-model.md"
  check_dir_files "$CONTRACTS_DIR" "contracts/"
  check_file "$QUICKSTART" "quickstart.md"
  check_file "$BDD" "manual_tests_bdd.md"
  $INCLUDE_TASKS && check_file "$TASKS" "tasks.md"
fi
