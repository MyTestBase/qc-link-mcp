#!/usr/bin/env bash
# Common helpers for the spec-kit scripts.
#
# qc-link-mcp is a standalone repo (not part of a monorepo workspace), so these scripts are
# self-contained here: this is the bash port with the same contract — same function names in
# spirit, same JSON keys out, same exit codes. Anything that reads a path must go through
# get_feature_paths so /speckit.plan, /speckit.tasks and /qc-gate all agree on where the active
# feature lives.

set -uo pipefail

# Repo root: .specify is the marker, not .git — spec-kit may be initialized in a subdirectory of a
# larger git repo, and the parent's toplevel would be the wrong answer.
find_specify_root() {
  local current
  current=$(cd "${1:-$PWD}" 2>/dev/null && pwd) || return 1
  while true; do
    [ -d "$current/.specify" ] && { printf '%s' "$current"; return 0; }
    local parent
    parent=$(dirname "$current")
    [ "$parent" = "$current" ] && return 1
    current="$parent"
  done
}

get_repo_root() {
  local root
  if root=$(find_specify_root "$PWD"); then printf '%s' "$root"; return 0; fi
  if root=$(git rev-parse --show-toplevel 2>/dev/null); then printf '%s' "$root"; return 0; fi
  ( cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd )
}

has_git() {
  command -v git >/dev/null 2>&1 || return 1
  local root; root=$(get_repo_root)
  [ -e "$root/.git" ] || return 1
  git -C "$root" rev-parse --is-inside-work-tree >/dev/null 2>&1
}

# `feat/003-rbac-audit` -> `003-rbac-audit`. Only strips a single leading segment, so a branch with
# more than two segments is returned untouched rather than mangled.
effective_branch_name() {
  local b="$1"
  if [[ "$b" =~ ^[^/]+/([^/]+)$ ]]; then printf '%s' "${BASH_REMATCH[1]}"; else printf '%s' "$b"; fi
}

get_current_branch() {
  # An explicit override wins, so a feature can be worked on from any branch.
  [ -n "${SPECIFY_FEATURE:-}" ] && { printf '%s' "$SPECIFY_FEATURE"; return 0; }

  local root; root=$(get_repo_root)
  if command -v git >/dev/null 2>&1 && [ -e "$root/.git" ]; then
    local b
    if b=$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null); then printf '%s' "$b"; return 0; fi
  fi

  # No git: fall back to the highest-numbered feature directory, so the scripts still work in a
  # tarball checkout.
  local specs_dir="$root/specs" latest="" highest=0
  if [ -d "$specs_dir" ]; then
    local d name num
    for d in "$specs_dir"/*/; do
      [ -d "$d" ] || continue
      name=$(basename "$d")
      if [[ "$name" =~ ^([0-9]{3,})- ]]; then
        num=$((10#${BASH_REMATCH[1]}))
        [ "$num" -gt "$highest" ] && { highest=$num; latest="$name"; }
      fi
    done
  fi
  [ -n "$latest" ] && { printf '%s' "$latest"; return 0; }
  printf 'main'
}

# A feature branch is `NNN-slug` (3+ digits), optionally behind one prefix segment (`feat/NNN-slug`).
check_feature_branch() {
  local raw="$1" hg="${2:-true}" b
  if [ "$hg" != "true" ]; then
    echo "[specify] Warning: git repository not detected; skipped branch validation" >&2
    return 0
  fi
  b=$(effective_branch_name "$raw")
  if [[ ! "$b" =~ ^[0-9]{3,}- ]]; then
    echo "ERROR: Not on a feature branch. Current branch: $raw" >&2
    echo "Feature branches are named like: 003-rbac-audit-log (optionally prefixed: feat/003-rbac-audit-log)" >&2
    return 1
  fi
  return 0
}

# Resolve specs/<dir> from the branch's numeric prefix, so `feat/003-rbac-audit` finds
# `specs/003-rbac-audit-log` even when the branch slug was shortened.
find_feature_dir_by_prefix() {
  local root="$1" branch="$2"
  local specs_dir="$root/specs" name prefix
  name=$(effective_branch_name "$branch")

  if [[ "$name" =~ ^([0-9]{3,})- ]]; then
    prefix="${BASH_REMATCH[1]}"
  else
    printf '%s' "$specs_dir/$name"; return 0
  fi

  local matches=() d
  for d in "$specs_dir/$prefix"-*/; do [ -d "$d" ] && matches+=("${d%/}"); done

  case "${#matches[@]}" in
    0) printf '%s' "$specs_dir/$name" ;;
    1) printf '%s' "${matches[0]}" ;;
    *) echo "ERROR: Multiple spec directories with prefix '$prefix': ${matches[*]}" >&2
       echo "Ensure exactly one spec directory exists per prefix." >&2
       return 1 ;;
  esac
}

# Exports REPO_ROOT, CURRENT_BRANCH, HAS_GIT, FEATURE_DIR and every per-feature artifact path.
# Resolution order for the feature directory: SPECIFY_FEATURE_DIRECTORY -> .specify/feature.json
# -> branch prefix.
get_feature_paths() {
  REPO_ROOT=$(get_repo_root)
  CURRENT_BRANCH=$(get_current_branch)
  if has_git; then HAS_GIT=true; else HAS_GIT=false; fi

  local feature_json="$REPO_ROOT/.specify/feature.json" pinned=""
  if [ -n "${SPECIFY_FEATURE_DIRECTORY:-}" ]; then
    pinned="$SPECIFY_FEATURE_DIRECTORY"
  elif [ -f "$feature_json" ] && command -v jq >/dev/null 2>&1; then
    pinned=$(jq -r '.feature_directory // empty' "$feature_json" 2>/dev/null)
  fi

  if [ -n "$pinned" ]; then
    case "$pinned" in /*) FEATURE_DIR="$pinned" ;; *) FEATURE_DIR="$REPO_ROOT/$pinned" ;; esac
  else
    FEATURE_DIR=$(find_feature_dir_by_prefix "$REPO_ROOT" "$CURRENT_BRANCH") || {
      echo "ERROR: Failed to resolve feature directory" >&2; exit 1; }
  fi

  FEATURE_SPEC="$FEATURE_DIR/spec.md"
  IMPL_PLAN="$FEATURE_DIR/plan.md"
  TASKS="$FEATURE_DIR/tasks.md"
  RESEARCH="$FEATURE_DIR/research.md"
  DATA_MODEL="$FEATURE_DIR/data-model.md"
  QUICKSTART="$FEATURE_DIR/quickstart.md"
  BDD="$FEATURE_DIR/manual_tests_bdd.md"
  DESIGN="$FEATURE_DIR/design.md"
  CONTRACTS_DIR="$FEATURE_DIR/contracts"
  CHECKLISTS_DIR="$FEATURE_DIR/checklists"

  export REPO_ROOT CURRENT_BRANCH HAS_GIT FEATURE_DIR FEATURE_SPEC IMPL_PLAN TASKS \
         RESEARCH DATA_MODEL QUICKSTART BDD DESIGN CONTRACTS_DIR CHECKLISTS_DIR
}

# True when .specify/feature.json pins the directory we resolved — /speckit.plan then skips the
# branch-name check, because the feature is addressed explicitly rather than by branch.
feature_json_matches_dir() {
  local root="$1" active="$2"
  local fj="$root/.specify/feature.json" fd
  [ -f "$fj" ] || return 1
  command -v jq >/dev/null 2>&1 || return 1
  fd=$(jq -r '.feature_directory // empty' "$fj" 2>/dev/null)
  [ -n "$fd" ] || return 1
  case "$fd" in /*) : ;; *) fd="$root/$fd" ;; esac
  [ -d "$fd" ] || return 1
  [ "$(cd "$fd" && pwd)" = "$(cd "$active" 2>/dev/null && pwd)" ]
}

# Template resolution: project overrides win over the core templates.
resolve_template() {
  local name="$1" root="$2"
  local override="$root/.specify/templates/overrides/$name.md"
  [ -f "$override" ] && { printf '%s' "$override"; return 0; }
  local core="$root/.specify/templates/$name.md"
  [ -f "$core" ] && { printf '%s' "$core"; return 0; }
  return 1
}

check_file()    { [ -f "$1" ] && echo "  [OK] $2" || echo "  [FAIL] $2"; }
check_dir_files() {
  if [ -d "$1" ] && [ -n "$(ls -A "$1" 2>/dev/null)" ]; then echo "  [OK] $2"; else echo "  [FAIL] $2"; fi
}
