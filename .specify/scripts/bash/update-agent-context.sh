#!/usr/bin/env bash
# Refresh the agent context file (CLAUDE.md) with the active feature's technical context.
#
# Usage: update-agent-context.sh [claude]
#
# qc-link-mcp is a standalone repo with a single agent manual, so this targets one path —
# $REPO_ROOT/CLAUDE.md — rather than a list of per-repo agent files. Rewrites only the block
# between the ACTIVE FEATURE markers in CLAUDE.md, so hand-written guidance above and below it
# survives. If the markers are absent the block is appended once.

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

AGENT="${1:-claude}"
[ "$AGENT" = "claude" ] || { echo "ERROR: unsupported agent '$AGENT' (only 'claude')" >&2; exit 1; }

get_feature_paths
TARGET="$REPO_ROOT/CLAUDE.md"
[ -f "$TARGET" ] || { echo "ERROR: $TARGET not found" >&2; exit 1; }

BEGIN="<!-- ACTIVE FEATURE: managed by .specify/scripts/bash/update-agent-context.sh -->"
END="<!-- /ACTIVE FEATURE -->"

# No feature resolves on this branch (no spec.md under FEATURE_DIR): nothing to report, and no
# marker block to seed — fail soft rather than inventing content or erroring.
if [ ! -f "$FEATURE_SPEC" ]; then
  echo "No feature resolves on branch '$CURRENT_BRANCH' (missing $FEATURE_SPEC) — no change made."
  exit 0
fi

# Template front-matter carries trailing "# comment" hints — strip them, and trim whitespace.
field() {
  sed -n "s/^$1:[[:space:]]*//p" "$FEATURE_SPEC" 2>/dev/null | head -1 \
    | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//'
}

SPEC_STATUS=$(field status);  SPEC_STATUS=${SPEC_STATUS:-unknown}
SPEC_VER=$(field version);    SPEC_VER=${SPEC_VER:-unknown}

FEATURE_SLUG="$(basename "$FEATURE_DIR")"
if [[ "$FEATURE_SLUG" =~ ^([0-9]{3,})-(.+)$ ]]; then
  FEATURE_NUM="${BASH_REMATCH[1]}"; FEATURE_ONLY_SLUG="${BASH_REMATCH[2]}"
else
  FEATURE_NUM="—"; FEATURE_ONLY_SLUG="$FEATURE_SLUG"
fi

# One line: feature number, slug, spec version and status — nothing else.
BLOCK=$(cat <<EOF
$BEGIN
**Active feature**: $FEATURE_NUM — \`$FEATURE_ONLY_SLUG\` · spec v$SPEC_VER · status \`$SPEC_STATUS\`
$END
EOF
)

tmp=$(mktemp); blockfile=$(mktemp)
trap 'rm -f "$tmp" "$blockfile"' EXIT
printf '%s\n' "$BLOCK" > "$blockfile"

if grep -qF "$BEGIN" "$TARGET"; then
  # The block is read from a file, not passed via -v: awk mangles embedded newlines in a -v value.
  awk -v begin="$BEGIN" -v end="$END" -v bf="$blockfile" '
    index($0, begin) { while ((getline line < bf) > 0) print line; close(bf); skip = 1; next }
    index($0, end)   { skip = 0; next }
    !skip            { print }
  ' "$TARGET" > "$tmp"
else
  cp "$TARGET" "$tmp"
  printf '\n%s\n' "$BLOCK" >> "$tmp"
fi
cp "$tmp" "$TARGET"

echo "Updated $TARGET → $(basename "$FEATURE_DIR") (spec v$SPEC_VER, status $SPEC_STATUS)"
