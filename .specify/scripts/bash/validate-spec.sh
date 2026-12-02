#!/usr/bin/env bash
# Validate feature artifacts against the constitution — so "follow the template" is a check, not a
# hope. Principle III (spec validity), Principle I (artifact chain), Principle IV (gate evidence).
#
# Usage:
#   validate-spec.sh                       # the active feature (from the branch)
#   validate-spec.sh specs/003-rbac-audit  # a specific feature folder
#   validate-spec.sh --all                 # every feature folder under specs/
#   validate-spec.sh --strict              # warnings become failures
#
# Exit 0 when every checked feature passes, 1 otherwise.

set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
. "$SCRIPT_DIR/common.sh"

STRICT=false
TARGETS=()
for a in "$@"; do
  case "$a" in
    --strict) STRICT=true ;;
    --all)    TARGETS=("__ALL__") ;;
    --help|-h) sed -n '2,14p' "$0"; exit 0 ;;
    *)        TARGETS+=("$a") ;;
  esac
done

ROOT=$(get_repo_root)
cd "$ROOT"

if [ "${TARGETS[0]:-}" = "__ALL__" ]; then
  TARGETS=()
  for d in specs/[0-9]*/; do [ -d "$d" ] && TARGETS+=("${d%/}"); done
  [ ${#TARGETS[@]} -eq 0 ] && { echo "No feature folders under specs/ — nothing to validate."; exit 0; }
elif [ ${#TARGETS[@]} -eq 0 ]; then
  get_feature_paths
  # On main, or any branch with no feature folder behind it, there is nothing to validate — that is
  # not a failure. Reporting "no spec.md" for a directory the branch never implied would be noise.
  if [ ! -d "$FEATURE_DIR" ]; then
    echo "No active feature for branch '$CURRENT_BRANCH' — nothing to validate."
    echo "Pass a folder (validate-spec.sh specs/003-slug) or use --all to sweep every feature."
    exit 0
  fi
  TARGETS=("$FEATURE_DIR")
fi

RED=''; YEL=''; GRN=''; OFF=''
if [ -t 1 ]; then RED=$'\033[31m'; YEL=$'\033[33m'; GRN=$'\033[32m'; OFF=$'\033[0m'; fi

total_errors=0
total_warnings=0

err()  { echo "  ${RED}ERROR${OFF}  $1"; errors=$((errors + 1)); }
warn() { echo "  ${YEL}WARN${OFF}   $1"; warnings=$((warnings + 1)); }
ok()   { echo "  ${GRN}ok${OFF}     $1"; }

# Front-matter value with the template's trailing "# hint" comments stripped.
fm() { sed -n "s/^$1:[[:space:]]*//p" "$2" 2>/dev/null | head -1 | sed -e 's/[[:space:]]*#.*$//' -e 's/[[:space:]]*$//'; }

for dir in "${TARGETS[@]}"; do
  dir="${dir%/}"
  errors=0; warnings=0
  echo
  echo "=== $dir"

  spec="$dir/spec.md"; plan="$dir/plan.md"; tasks="$dir/tasks.md"; bdd="$dir/manual_tests_bdd.md"

  if [ ! -f "$spec" ]; then
    err "no spec.md — every feature folder needs one (Principle I)"
    total_errors=$((total_errors + errors)); continue
  fi

  # --- 1. front-matter (Principle III.1) ----------------------------------
  # Constitution Principle III lists these keys exactly. `scope` is a qbase key this repo's
  # spec-template.md does not carry; the sibling_* keys are required here and must be null rather
  # than absent, so "no sibling" reads differently from "nobody filled it in".
  for k in feature slug version status brd_sources repo_role sibling_repo sibling_spec sibling_issue owner last_updated; do
    v=$(fm "$k" "$spec")
    if [ -z "$v" ]; then err "front-matter missing: $k"
    elif [[ "$v" == *"<"*">"* ]]; then err "front-matter still a placeholder: $k: $v"
    fi
  done

  # A sibling path that does not resolve means the cross-repo half was renamed, moved or never
  # created — and nothing else would ever tell you (Principle III, front-matter).
  #
  # But "does not resolve" has two causes, and only one is a defect. `sibling_spec` is a path into a
  # *neighbouring repo*, which exists in the workspace and does not exist anywhere else. In CI only
  # this repo is checked out, so the sibling repo is simply absent — and failing there would make the
  # check impossible to satisfy for every cross-repo feature, which is the normal shape of work here.
  #
  # So the two cases are separated. Sibling repo absent → skip, and say so. Sibling repo present but
  # the spec missing → the real drift this check exists to catch, and still an error.
  #
  # This mirrors `create-new-feature.sh`, which already treats an unreachable peer as "not an error"
  # for exactly the same reason.
  sib=$(fm sibling_spec "$spec" | tr -d '"'"'"'\'"'"'')
  case "$sib" in
    ""|null|~|none) : ;;
    *)
      case "$sib" in
        /*) sib_abs="$sib" ;;
        *)  sib_abs="$(dirname "$spec")/$sib" ;;
      esac
      # The sibling repo root is the path with `/specs/<NNN>-<slug>/spec.md` removed.
      sib_repo="${sib_abs%/specs/*}"
      if [ ! -d "$sib_repo" ]; then
        ok "sibling_spec not verified — sibling repo not checked out ($sib)"
      elif [ ! -e "$sib_abs" ]; then
        err "sibling_spec does not resolve: $sib"
      else
        ok "sibling_spec resolves"
      fi
      ;;
  esac

  status=$(fm status "$spec")
  case "$status" in
    Draft|Review|Approved|Implemented|Deprecated) ok "status: $status" ;;
    "") ;;  # already reported missing
    *)  err "status '$status' is not one of Draft/Review/Approved/Implemented/Deprecated" ;;
  esac

  # --- 2. required sections ------------------------------------------------
  # Matched on the heading text, not its number, so renumbering a section does not fail the check.
  declare -a required=(
    "Overview"
    "Non-Goals"
    "Technical Decisions"
    "Functional Requirements"
    "Non-Functional Requirements"
    "Success Criteria"
    "Traceability Matrix"
  )
  for s in "${required[@]}"; do
    grep -qiE "^#{2,3} .*${s}" "$spec" || err "missing required section: $s"
  done

  # --- 3. requirements are real (Principle III.3) --------------------------
  frs=$(grep -oE '^### (FR|NFR)-[0-9]+' "$spec" | awk '{print $2}' | sort -u)
  if [ -z "$frs" ]; then
    err "no FR-/NFR- requirements defined"
  else
    n=$(printf '%s\n' "$frs" | grep -c .)
    ok "$n requirement(s) defined"
    for fr in $frs; do
      # Every requirement needs at least one acceptance criterion, and a criterion that still says
      # "works correctly" is exactly what Principle III.3 forbids.
      block=$(awk -v id="### $fr" 'index($0,id)==1{f=1;next} /^### /{f=0} f' "$spec")
      # spec-template.md writes criteria as "- AC-1.1 · ..." (no checkbox); the older qbase form
      # "- [ ] AC-1.1" is still accepted so a spec carried over from that repo validates here.
      if ! printf '%s' "$block" | grep -qE '^[[:space:]]*- (\[ \] )?AC-[0-9]+\.[0-9]+'; then
        [[ "$fr" == NFR-* ]] || err "$fr has no acceptance criteria"
      fi
      printf '%s' "$block" | grep -qiE 'works correctly|behaves properly|as expected\b' \
        && err "$fr has an untestable criterion (\"works correctly\" and friends are not checkable)"
      printf '%s' "$block" | grep -qE '\*\*Source\*\*:' \
        || warn "$fr states no BRD source (or [DERIVED] with a reason)"
    done
  fi

  # --- 3b. requirement versioning (Principle III, rules 3-5) --------------
  # A requirement whose **Changed** version is not the one it was introduced at must have a Change
  # Log row naming it at that version. A silent behavior change is the defect this catches.
  # Headings are matched on their text with an optional "N. " number, so renumbering a section does
  # not quietly disable the check. Spec versions (Since/Changed, Change Log) are three-component;
  # the requirement's own vX.Y on the heading is a different number and is not compared here.
  for fr in $frs; do
    fields=$(awk -v id="$fr" '
      index($0, "### " id " ")==1 || index($0, "### " id ":")==1 {found=1; next}
      /^### /{found=0}
      found && /^\*\*Priority\*\*/ {print; exit}
    ' "$spec")
    changed=$(printf '%s' "$fields" | sed -n 's/.*\*\*Changed\*\*:[[:space:]]*\([0-9][0-9.]*\).*/\1/p')
    since=$(printf '%s' "$fields" | sed -n 's/.*\*\*Since\*\*:[[:space:]]*\([0-9][0-9.]*\).*/\1/p')
    if [ -z "$changed" ]; then
      # The NFR template carries no Since/Changed line; FRs always do.
      case "$fr" in NFR-*) : ;; *) err "$fr has no **Changed** version" ;; esac
      continue
    fi
    [ "$changed" = "$since" ] && continue
    # Dots are literal here: an unescaped 1.1.0 would also match a row reading 1X1X0.
    changed_re=$(printf '%s' "$changed" | sed 's/\./\\./g')
    # Read the log into a variable first: piping awk into `grep -q` under `pipefail` lets grep exit on
    # its first match while awk is still writing, awk dies of SIGPIPE, and the pipeline reports
    # failure — a false "no Change Log row" that only shows up on fast runners (Linux CI).
    change_log=$(awk '/^##+ ([0-9]+\. )?Change Log/,0' "$spec")
    if ! grep -q "| *$changed_re *|.*| *$fr *|" <<<"$change_log"; then
      err "$fr changed at $changed but no Change Log row names it at that version"
    fi
  done

  # --- 4. no leftover placeholders ----------------------------------------
  #
  # `<Word>` means an unfilled template placeholder — but only in prose. Inside a code span or a
  # fenced block it is ordinary notation that a spec *should* be using: `TC-<AREA>-NNNN` is how the
  # automation repos document their id scheme, `?installation_id=<id>` is how an example URL names a
  # parameter, and `{setAt:<ISO8601>}` is how a response shape names a type. Flagging those forced a
  # choice between a false gate failure and rewriting good documentation into worse documentation.
  #
  # So code is blanked before the scan. awk emits one line per input line, so the line numbers grep
  # reports still point at the real lines.
  ph=$(awk '
    /^[[:space:]]*```/ { fence = !fence; print ""; next }
    fence              { print ""; next }
                       { gsub(/`[^`]*`/, ""); print }
  ' "$spec" | grep -nE '<[A-Za-z][^>]*>|\[NEEDS CLARIFICATION' | grep -vE '^\s*[0-9]+:\s*(<!--|-->)' | head -5)
  if [ -n "$ph" ]; then
    if [ "$status" = "Approved" ] || [ "$status" = "Implemented" ]; then
      err "an $status spec still contains template placeholders:"
      printf '%s\n' "$ph" | sed 's/^/           /'
    else
      warn "template placeholders remain (fine while $status):"
      printf '%s\n' "$ph" | head -2 | sed 's/^/           /'
    fi
  fi

  # --- 5. plan & tasks (Principle I) ---------------------------------------
  if [ -f "$plan" ]; then ok "plan.md present"; else
    [ "$status" = "Draft" ] && warn "no plan.md yet — run /speckit.plan" || err "no plan.md"
  fi

  if [ -f "$tasks" ]; then
    ok "tasks.md present"
    # Every requirement must be claimed by at least one task.
    for fr in $frs; do
      grep -q "\b$fr\b" "$tasks" || err "$fr is covered by no task in tasks.md"
    done
    # Design section 1: a requirement with no task is incomplete work (checked just above); a task
    # citing no requirement is unauthorized scope. Phase-verification tasks (T<n>.V) are exempt —
    # they verify a phase, not a single requirement.
    while IFS= read -r line; do
      printf '%s' "$line" | grep -Eq '(FR|NFR)-[0-9]+' \
        || err "task cites no requirement: ${line# }"
    done < <(grep -E '^[[:space:]]*-[[:space:]]*\[[ x~!]\][[:space:]]*\*\*T[0-9]+\.[0-9]+' "$tasks")
    # Gate hygiene (Principle IV): an [x] with an empty evidence line, or a [~] with no reason.
    unevidenced=$(awk '
      /^[[:space:]]*-[[:space:]]*\[x\][[:space:]]*\*\*T/ { t=$0; pending=1; next }
      pending && /evidence:[[:space:]]*$/ { print t; pending=0; next }
      /^[[:space:]]*-[[:space:]]*\[[ x~!]\][[:space:]]*\*\*T/ { pending=0 }
    ' "$tasks")
    if [ -n "$unevidenced" ]; then
      err "task(s) marked [x] with an empty evidence line:"
      printf '%s\n' "$unevidenced" | head -3 | sed 's/^/           /'
    fi
    # A bare [~] is an unexplained skip, and gates 8 and 9 — the ones that prove the thing actually
    # works and actually shipped — may never be skipped at all (Principle IV, Principle V).
    # Each gate name is matched on its own: qbase's [a-z]+ never matched k6 or e2e, so a bare
    # "[~] k6" went unreported, and a valid "[~] e2e (N/A: ...)" elsewhere on the same line
    # suppressed the whole line.
    while IFS= read -r line; do
      printf '%s' "$line" | grep -Eq '\[~\][[:space:]]*(live|deploy)([^a-z0-9]|$)' \
        && err "live/deploy marked N/A — never permitted (Principle IV): ${line# }"
      for g in spec impl unit integration bdd k6 e2e; do
        printf '%s' "$line" | grep -Eq "\[~\][[:space:]]*$g([^a-z0-9]|$)" || continue
        printf '%s' "$line" | grep -Eq "\[~\][[:space:]]*$g[[:space:]]*\(N/A:[^)]+\)" \
          || err "[~] $g has no (N/A: reason): ${line# }"
      done
    done < <(grep '\[~\]' "$tasks")
  else
    [ "$status" = "Draft" ] && warn "no tasks.md yet — run /speckit.tasks" || err "no tasks.md"
  fi

  # --- 6. tests cite their requirement (Principle II) ----------------------
  if [ "$status" = "Implemented" ]; then
    for fr in $frs; do
      # This repo is standalone: vitest suites live beside the code under src/ and integration
      # suites under tests/. There is no k6 or e2e tree here (gates 6 and 7 are [~]), so those
      # paths are deliberately absent rather than grepped and always missing.
      grep -rqE "\b$fr\b" src tests "$bdd" 2>/dev/null \
        || err "$fr is cited by no test or BDD scenario"
    done
    [ -f "$bdd" ] || err "no manual_tests_bdd.md — gate 5 is never N/A"
  fi

  # --- 7. functional case suite (post-approval) ----------------------------
  if [ "$status" = "Approved" ] || [ "$status" = "Implemented" ]; then
    if [ -d specs/functional ] && grep -rqlE "\b$(basename "$dir")\b|$(fm feature "$spec")" specs/functional 2>/dev/null; then
      ok "functional case suite references this feature"
    else
      warn "no functional case suite under specs/functional/ references this feature — run /qc-functional"
    fi
  fi

  echo "  --- $errors error(s), $warnings warning(s)"
  total_errors=$((total_errors + errors))
  total_warnings=$((total_warnings + warnings))
done

echo
if [ "$total_errors" -gt 0 ]; then
  echo "${RED}FAIL${OFF}: $total_errors error(s), $total_warnings warning(s)"
  exit 1
fi
if $STRICT && [ "$total_warnings" -gt 0 ]; then
  echo "${YEL}FAIL (strict)${OFF}: $total_warnings warning(s)"
  exit 1
fi
echo "${GRN}PASS${OFF}: 0 errors, $total_warnings warning(s)"
exit 0
