#!/usr/bin/env bash
# Scaffold plan.md for the active feature from the plan template.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

JSON=false
for a in "$@"; do case "$a" in --json) JSON=true ;; --help|-h) echo "Usage: setup-plan.sh [--json]"; exit 0 ;; esac; done

get_feature_paths

# A pinned feature.json addresses the feature explicitly, so branch naming is not required.
if ! feature_json_matches_dir "$REPO_ROOT" "$FEATURE_DIR"; then
  check_feature_branch "$CURRENT_BRANCH" "$HAS_GIT" || exit 1
fi

mkdir -p "$FEATURE_DIR"

if [ -f "$IMPL_PLAN" ]; then
  echo "Plan already exists at $IMPL_PLAN, skipping template copy" >&2
elif template=$(resolve_template "plan-template" "$REPO_ROOT"); then
  cp "$template" "$IMPL_PLAN"
else
  echo "WARNING: plan template not found" >&2
  : > "$IMPL_PLAN"
fi

if $JSON; then
  printf '{"FEATURE_SPEC":"%s","IMPL_PLAN":"%s","SPECS_DIR":"%s","BRANCH":"%s","HAS_GIT":%s}\n' \
    "$FEATURE_SPEC" "$IMPL_PLAN" "$FEATURE_DIR" "$CURRENT_BRANCH" "$HAS_GIT"
else
  echo "FEATURE_SPEC: $FEATURE_SPEC"
  echo "IMPL_PLAN:    $IMPL_PLAN"
  echo "SPECS_DIR:    $FEATURE_DIR"
  echo "BRANCH:       $CURRENT_BRANCH"
  echo "HAS_GIT:      $HAS_GIT"
fi
