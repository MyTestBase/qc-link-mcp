#!/usr/bin/env bash
# Create a new feature: allocate the next number, create the branch, scaffold specs/NNN-slug/.
#
# Usage:
#   create-new-feature.sh --json --number 5 --short-name "rbac-audit" "Add an RBAC audit log"
#   create-new-feature.sh --json "Add an RBAC audit log"      # number/slug derived
#
# Prints a JSON object with BRANCH_NAME, SPEC_FILE, FEATURE_DIR, FEATURE_NUM.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

JSON=false NUMBER="" SHORT_NAME="" DESC=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --json)       JSON=true; shift ;;
    --number)     NUMBER="$2"; shift 2 ;;
    --short-name) SHORT_NAME="$2"; shift 2 ;;
    --help|-h)    sed -n '2,10p' "$0"; exit 0 ;;
    *)            DESC="${DESC:+$DESC }$1"; shift ;;
  esac
done

[ -n "$DESC" ] || { echo "ERROR: No feature description provided" >&2; exit 1; }

REPO_ROOT=$(get_repo_root)
SPECS_DIR="$REPO_ROOT/specs"
mkdir -p "$SPECS_DIR"

slugify() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' \
    | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-40
}

[ -n "$SHORT_NAME" ] || SHORT_NAME=$(printf '%s' "$DESC" | tr ' ' '\n' | head -4 | tr '\n' ' ')
SLUG=$(slugify "$SHORT_NAME")
[ -n "$SLUG" ] || { echo "ERROR: could not derive a slug from '$SHORT_NAME'" >&2; exit 1; }

# Highest existing number across spec directories and branches — the three sources the
# /speckit.specify command is told to reconcile.
highest=0
bump() { local n=$((10#$1)); [ "$n" -gt "$highest" ] && highest=$n; return 0; }
for d in "$SPECS_DIR"/*/; do
  [ -d "$d" ] || continue
  bn=$(basename "$d")
  [[ "$bn" =~ ^([0-9]{3,})- ]] && bump "${BASH_REMATCH[1]}"
done

# Peer repos: one feature number spans every QC-Link repo in the workspace (design §5). Peers are
# DISCOVERED, not listed — any sibling `qc-link-*` directory that is a git repo counts. This
# replaced a hardcoded backend<->frontend map that silently handed any third repo a colliding
# number: an unlisted repo fell through to its own local maximum, which for a fresh repo is zero.
# See qc-link-backend#105. A peer with no `specs/` tree yet (a new repo) still contributes its
# branch numbers. An unreachable or absent peer is not an error — a lone clone allocates correctly
# from its own history, which is why the fallback exists and why it must never be the only source
# when peers ARE present.
WORKSPACE_ROOT="$(dirname "$REPO_ROOT")"
for PEER_ROOT in "$WORKSPACE_ROOT"/qc-link-*; do
  [ -d "$PEER_ROOT" ] || continue
  [ "$(cd "$PEER_ROOT" && pwd -P)" != "$(cd "$REPO_ROOT" && pwd -P)" ] || continue
  [ -e "$PEER_ROOT/.git" ] || continue
  if [ -d "$PEER_ROOT/specs" ]; then
    for d in "$PEER_ROOT/specs"/*/; do
      [ -d "$d" ] || continue
      bn=$(basename "$d")
      [[ "$bn" =~ ^([0-9]{3,})- ]] && bump "${BASH_REMATCH[1]}"
    done
  fi
  while IFS= read -r b; do
    b=$(effective_branch_name "${b##*/}")
    [[ "$b" =~ ^([0-9]{3,})- ]] && bump "${BASH_REMATCH[1]}"
  done < <(git -C "$PEER_ROOT" branch -a --format='%(refname:short)' 2>/dev/null)
done

if command -v git >/dev/null 2>&1 && [ -e "$REPO_ROOT/.git" ]; then
  while IFS= read -r b; do
    b=$(effective_branch_name "${b##*/}")
    [[ "$b" =~ ^([0-9]{3,})- ]] && bump "${BASH_REMATCH[1]}"
  done < <(git -C "$REPO_ROOT" branch -a --format='%(refname:short)' 2>/dev/null)
fi

if [ -n "$NUMBER" ]; then
  FEATURE_NUM=$(printf '%03d' "$((10#$NUMBER))")
else
  FEATURE_NUM=$(printf '%03d' "$((highest + 1))")
fi

FEATURE_DIR="$SPECS_DIR/$FEATURE_NUM-$SLUG"
BRANCH_NAME="feat/$FEATURE_NUM-$SLUG"
SPEC_FILE="$FEATURE_DIR/spec.md"

if [ -d "$FEATURE_DIR" ]; then
  echo "ERROR: $FEATURE_DIR already exists — pick another number or slug." >&2
  exit 1
fi

# design.md and research.md are written on demand by the designer / architect agents — an empty
# scaffold would make validate-spec.sh's "required sections" check meaningless.
mkdir -p "$FEATURE_DIR/checklists" "$FEATURE_DIR/contracts"

if template=$(resolve_template "spec-template" "$REPO_ROOT"); then
  cp "$template" "$SPEC_FILE"
else
  : > "$SPEC_FILE"
fi

if command -v git >/dev/null 2>&1 && [ -e "$REPO_ROOT/.git" ]; then
  if git -C "$REPO_ROOT" show-ref --verify --quiet "refs/heads/$BRANCH_NAME"; then
    git -C "$REPO_ROOT" checkout "$BRANCH_NAME" >/dev/null 2>&1
  else
    git -C "$REPO_ROOT" checkout -b "$BRANCH_NAME" >/dev/null 2>&1
  fi
fi

if $JSON; then
  printf '{"BRANCH_NAME":"%s","SPEC_FILE":"%s","FEATURE_DIR":"%s","FEATURE_NUM":"%s"}\n' \
    "$BRANCH_NAME" "$SPEC_FILE" "$FEATURE_DIR" "$FEATURE_NUM"
else
  echo "BRANCH_NAME: $BRANCH_NAME"
  echo "SPEC_FILE:   $SPEC_FILE"
  echo "FEATURE_DIR: $FEATURE_DIR"
  echo "FEATURE_NUM: $FEATURE_NUM"
fi
