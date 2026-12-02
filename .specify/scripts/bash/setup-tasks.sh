#!/usr/bin/env bash
# Resolve the tasks template and report which design docs are available for /speckit.tasks.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

JSON=false
for a in "$@"; do case "$a" in --json) JSON=true ;; --help|-h) echo "Usage: setup-tasks.sh [--json]"; exit 0 ;; esac; done

get_feature_paths

if ! feature_json_matches_dir "$REPO_ROOT" "$FEATURE_DIR"; then
  check_feature_branch "$CURRENT_BRANCH" "$HAS_GIT" || exit 1
fi

[ -f "$IMPL_PLAN" ]    || { echo "ERROR: plan.md not found in $FEATURE_DIR — run /speckit.plan first." >&2; exit 1; }
[ -f "$FEATURE_SPEC" ] || { echo "ERROR: spec.md not found in $FEATURE_DIR — run /speckit.specify first." >&2; exit 1; }

docs=()
[ -f "$RESEARCH" ]   && docs+=("research.md")
[ -f "$DATA_MODEL" ] && docs+=("data-model.md")
[ -d "$CONTRACTS_DIR" ] && [ -n "$(ls -A "$CONTRACTS_DIR" 2>/dev/null)" ] && docs+=("contracts/")
[ -f "$QUICKSTART" ] && docs+=("quickstart.md")

TASKS_TEMPLATE=$(resolve_template "tasks-template" "$REPO_ROOT") || {
  echo "ERROR: tasks template not found. Expected $REPO_ROOT/.specify/templates/tasks-template.md" >&2
  exit 1; }

if $JSON; then
  printf '{"FEATURE_DIR":"%s","TASKS_TEMPLATE":"%s","AVAILABLE_DOCS":[' "$FEATURE_DIR" "$TASKS_TEMPLATE"
  for i in "${!docs[@]}"; do [ "$i" -gt 0 ] && printf ','; printf '"%s"' "${docs[$i]}"; done
  printf ']}\n'
else
  echo "FEATURE_DIR:    $FEATURE_DIR"
  echo "TASKS_TEMPLATE: $TASKS_TEMPLATE"
  echo "AVAILABLE_DOCS:"
  check_file "$RESEARCH" "research.md"
  check_file "$DATA_MODEL" "data-model.md"
  check_dir_files "$CONTRACTS_DIR" "contracts/"
  check_file "$QUICKSTART" "quickstart.md"
fi
