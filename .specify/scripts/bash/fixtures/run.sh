#!/usr/bin/env bash
# The validator's test suite. Each fixture breaks exactly one rule; 900-good breaks none.
#
# A fixture suite nothing runs is a suite that stays green while the checks rot, so this runs them
# all and asserts the expected exit code for each. Exits 0 only when every expectation holds.
#
# Usage: .specify/scripts/bash/fixtures/run.sh

set -uo pipefail
FIXTURES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VALIDATOR="$(cd "$FIXTURES_DIR/.." && pwd)/validate-spec.sh"

[ -f "$VALIDATOR" ] || { echo "FAIL: validator not found at $VALIDATOR"; exit 1; }

# fixture:expected-exit-code — Bash 3.2, so a plain list, not an associative array.
# 903 and 905 are a pair, and the pairing is the point: `sibling_spec` is a path into a neighbouring
# repo, so "does not resolve" has two causes and only one is a defect. 903 has the sibling repo
# present with the spec missing (drift — must fail); 905 has the sibling repo absent altogether (CI,
# a lone clone — must pass). Collapsing either into the other makes cross-repo features either
# unvalidatable or unshippable.
CASES="900-good:0 901-noversionbump:1 902-bareNA:1 903-badsibling:1 904-orphanfr:1 905-siblingrepoabsent:0"

RED=''; GRN=''; OFF=''
if [ -t 1 ]; then RED=$'\033[31m'; GRN=$'\033[32m'; OFF=$'\033[0m'; fi

failures=0
for c in $CASES; do
  name="${c%%:*}"; want="${c##*:}"
  if [ ! -d "$FIXTURES_DIR/$name" ]; then
    echo "  ${RED}FAIL${OFF}  $name — fixture directory is missing"
    failures=$((failures + 1)); continue
  fi
  SPECIFY_FEATURE_DIRECTORY="$FIXTURES_DIR/$name" bash "$VALIDATOR" >/dev/null 2>&1
  got=$?
  if [ "$got" = "$want" ]; then
    echo "  ${GRN}pass${OFF}  $name exit=$got (expected $want)"
  else
    echo "  ${RED}FAIL${OFF}  $name exit=$got (expected $want)"
    failures=$((failures + 1))
  fi
done

echo
if [ "$failures" -gt 0 ]; then
  echo "${RED}FAIL${OFF}: $failures fixture expectation(s) violated — a check is missing or over-firing."
  exit 1
fi
echo "${GRN}PASS${OFF}: all 6 fixtures behave as specified."
exit 0
