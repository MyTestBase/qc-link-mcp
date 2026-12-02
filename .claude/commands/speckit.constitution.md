---
description: Create or update the project constitution from interactive or provided principle inputs, ensuring all dependent templates stay in sync.
handoffs: 
  - label: Build Specification
    agent: speckit.specify
    prompt: Implement the feature specification based on the updated constitution. I want to build...
---

## User Input

```text
$ARGUMENTS
```

You **MUST** consider the user input before proceeding (if not empty).

## Outline

You are updating the project constitution at `.specify/memory/constitution.md`. This file is a TEMPLATE containing placeholder tokens in square brackets (e.g. `[PROJECT_NAME]`, `[PRINCIPLE_1_NAME]`). Your job is to (a) collect/derive concrete values, (b) fill the template precisely, and (c) propagate any amendments across dependent artifacts — **including this repo's sibling copy in `qc-link-frontend`, in the same session** (see step 0 below).

> [!IMPORTANT]
> **This is the one place drift between the two repos is most likely.** `qc-link-backend` and
> `qc-link-frontend` each carry their own `.specify/memory/constitution.md`, kept deliberately
> identical except for gate applicability, repo-specific names/paths, and rules that only apply to
> one repo's stack or roles (the frontend's React Query / Zustand rules and its `designer` role; this
> backend's TypeORM/migration rules, this repo's authorization-inheritance and release rules). A script that used to keep the files in sync
> automatically was deliberately removed as part of this repo-local port — there is now **no
> mechanical guard** against the two constitutions silently diverging. Amending only one repo's copy
> is not a partial amendment; it is a broken one, because a cross-repo feature session in the other
> repo will read a contract that no longer agrees with this one.

0. **Before drafting anything, confirm you can reach the sibling repo's constitution** —
   `../qc-link-frontend/.specify/memory/constitution.md` — from this working directory. If it is not
   reachable (the sibling is not cloned alongside this repo), stop and tell the user: the amendment
   cannot be applied safely from here, and it must be re-run once both repos' checkouts are available
   in the same session, or run twice — once per repo, in the same sitting — with the two results
   diffed against each other afterward to confirm they agree everywhere they are supposed to.

Follow this execution flow:

1. Load the existing constitution template at `.specify/memory/constitution.md`.
   - Identify every placeholder token of the form `[ALL_CAPS_IDENTIFIER]`.
   **IMPORTANT**: The user might require less or more principles than the ones used in the template. If a number is specified, respect that - follow the general template. You will update the doc accordingly.

2. Collect/derive values for placeholders:
   - If user input (conversation) supplies a value, use it.
   - Otherwise infer from existing repo context (README, docs, prior constitution versions if embedded).
   - For governance dates: `RATIFICATION_DATE` is the original adoption date (if unknown ask or mark TODO), `LAST_AMENDED_DATE` is today if changes are made, otherwise keep previous.
   - `CONSTITUTION_VERSION` must increment according to semantic versioning rules:
     - MAJOR: Backward incompatible governance/principle removals or redefinitions.
     - MINOR: New principle/section added or materially expanded guidance.
     - PATCH: Clarifications, wording, typo fixes, non-semantic refinements.
   - If version bump type ambiguous, propose reasoning before finalizing.

3. Draft the updated constitution content:
   - Replace every placeholder with concrete text (no bracketed tokens left except intentionally retained template slots that the project has chosen not to define yet—explicitly justify any left).
   - Preserve heading hierarchy and comments can be removed once replaced unless they still add clarifying guidance.
   - Ensure each Principle section: succinct name line, paragraph (or bullet list) capturing non‑negotiable rules, explicit rationale if not obvious.
   - Ensure Governance section lists amendment procedure, versioning policy, and compliance review expectations.

4. Consistency propagation checklist (convert prior checklist into active validations):
   - Read `.specify/templates/plan-template.md` and ensure any "Constitution Check" or rules align with updated principles.
   - Read `.specify/templates/spec-template.md` for scope/requirements alignment—update if constitution adds/removes mandatory sections or constraints.
   - Read `.specify/templates/tasks-template.md` and ensure task categorization reflects new or removed principle-driven task types (e.g., observability, versioning, testing discipline).
   - Read each command file in `.claude/commands/*.md` and each skill in `.claude/skills/*/SKILL.md`
     (including this one) to verify no outdated references remain when the amendment changes gate
     names, role names, or repo-specific facts they restate.
   - Read any runtime guidance docs (e.g., `CLAUDE.md`) and update references to principles changed.
   - **Apply the same amendment to `../qc-link-frontend/.specify/memory/constitution.md`**, adjusting
     only the deliberate per-repo differences called out at the top of this file. Run this same
     execution flow (steps 1–8) a second time against the sibling's file, in this session, before
     reporting the amendment as done. An amendment that lands in one repo's constitution and not the
     other is not finished — it is the drift this step exists to prevent.

5. Produce a Sync Impact Report (prepend as an HTML comment at top of the constitution file after update):
   - Version change: old → new
   - List of modified principles (old title → new title if renamed)
   - Added sections
   - Removed sections
   - Templates requiring updates (✅ updated / ⚠ pending) with file paths
   - Follow-up TODOs if any placeholders intentionally deferred.

6. Validation before final output:
   - No remaining unexplained bracket tokens.
   - Version line matches report.
   - Dates ISO format YYYY-MM-DD.
   - Principles are declarative, testable, and free of vague language ("should" → replace with MUST/SHOULD rationale where appropriate).

7. Write the completed constitution back to `.specify/memory/constitution.md` (overwrite).

8. Output a final summary to the user with:
   - New version and bump rationale.
   - Any files flagged for manual follow-up.
   - **Confirmation that the sibling repo's constitution was amended in this same session** (or,
     if it could not be reached, a clear statement that the amendment is incomplete until it is).
   - Suggested commit message per repo (e.g., `docs: amend constitution to vX.Y.Z (principle additions + governance update)`) — this is two commits, one per repo, not one.

Formatting & Style Requirements:

- Use Markdown headings exactly as in the template (do not demote/promote levels).
- Wrap long rationale lines to keep readability (<100 chars ideally) but do not hard enforce with awkward breaks.
- Keep a single blank line between sections.
- Avoid trailing whitespace.

If the user supplies partial updates (e.g., only one principle revision), still perform validation and version decision steps.

If critical info missing (e.g., ratification date truly unknown), insert `TODO(<FIELD_NAME>): explanation` and include in the Sync Impact Report under deferred items.

Do not create a new template; always operate on the existing `.specify/memory/constitution.md` file.
