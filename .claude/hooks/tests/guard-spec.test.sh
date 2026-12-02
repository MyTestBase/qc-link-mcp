#!/usr/bin/env bash
# Exercises guard-spec.sh through its real stdin contract. Runnable from any working directory.
#
# The three cases differ only by the branch and spec status the hook resolves, so each is run
# against a throwaway git repo pointed at by CLAUDE_PROJECT_DIR. Nothing here touches the real
# repo's branches or specs/ — a test that switches the working branch is a test that can lose work.
set -uo pipefail
# Resolve the hook from THIS script's own location, never from $PWD. An empty hook output is the
# allow signal (see check() below), so a hook path that does not exist would make every allow case
# pass vacuously — hence the hard existence check rather than a silent miss.
TEST_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
HOOK="$TEST_DIR/../guard-spec.sh"
if [ ! -f "$HOOK" ]; then
  echo "FATAL - hook not found at $HOOK" >&2
  exit 2
fi
SRC_EDIT='{"tool_name":"Edit","tool_input":{"file_path":"src/services/audit.service.ts"}}'
pass=0; fail=0

# A hook that allows exits 0 with NO output, so `jq` gets an empty stream and prints nothing.
# Empty is therefore the allow signal; only a JSON body can carry a deny.
check() { # name expected_decision payload
  local out got
  out=$(printf '%s' "$3" | bash "$HOOK" 2>/dev/null)
  if [ -z "$out" ]; then
    got=allow
  else
    got=$(printf '%s' "$out" | jq -r '.hookSpecificOutput.permissionDecision // "allow"')
  fi
  if [ "$got" = "$2" ]; then pass=$((pass+1)); echo "ok   - $1"
  else fail=$((fail+1)); echo "FAIL - $1 (expected $2, got $got)"; fi
}

# fixture <branch> [spec-status|nospec] — builds a fresh repo and exports CLAUDE_PROJECT_DIR.
#   omitted   -> no specs/905-*/ folder at all
#   nospec    -> the folder exists but holds no spec.md
#   <status>  -> the folder holds a spec.md with that status
fixture() {
  CLAUDE_PROJECT_DIR=$(mktemp -d)
  export CLAUDE_PROJECT_DIR
  git -C "$CLAUDE_PROJECT_DIR" init -q
  # An unborn HEAD makes `rev-parse --abbrev-ref HEAD` fail, which the hook reads as "not a git
  # repo" and allows — so the fixture needs one real commit before the branch means anything.
  git -C "$CLAUDE_PROJECT_DIR" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
  git -C "$CLAUDE_PROJECT_DIR" checkout -q -b "$1"
  if [ -n "${2:-}" ]; then
    mkdir -p "$CLAUDE_PROJECT_DIR/specs/905-guard-fixture"
    if [ "$2" != "nospec" ]; then
      printf -- '---\nstatus: %s\n---\n' "$2" > "$CLAUDE_PROJECT_DIR/specs/905-guard-fixture/spec.md"
    fi
  fi
}
cleanup() { [ -n "${CLAUDE_PROJECT_DIR:-}" ] && rm -rf "$CLAUDE_PROJECT_DIR"; }
trap cleanup EXIT

fixture feat/905-guard-fixture Draft
check "src edit on draft-spec feature branch is denied" deny "$SRC_EDIT"
cleanup

fixture feat/905-guard-fixture Approved
check "src edit on approved-spec feature branch is allowed" allow "$SRC_EDIT"
cleanup

# The boundary the two cases below pin: a feature folder with no spec.md is someone coding before
# writing the contract (deny, Principle I); a numeric branch with no folder at all is a feature that
# does not exist yet, or an incidental number (allow). Failing open on the first would let a whole
# feature be written with no requirement behind it.
fixture feat/905-guard-fixture nospec
check "src edit on a feature folder with no spec.md is denied" deny "$SRC_EDIT"
cleanup

fixture feat/905-guard-fixture
check "src edit on a numeric branch with no feature folder is allowed" allow "$SRC_EDIT"
cleanup

fixture chore/sdd-repo-local
check "src edit with no feature folder is allowed" allow "$SRC_EDIT"
check "spec edit is always allowed" allow \
  '{"tool_name":"Write","tool_input":{"file_path":"specs/900-x/spec.md"}}'
cleanup

echo "passed=$pass failed=$fail"
[ "$fail" -eq 0 ]
