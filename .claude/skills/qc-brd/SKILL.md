---
name: qc-brd
description: Turn a raw request, a feature idea, or existing shipped behavior into a numbered Business Requirements Document under specs/brds/. Use when the user asks for a BRD, describes a new feature in business terms, says "write requirements for", "document this feature", or wants existing functionality captured as requirements before a spec is written.
---

# qc-brd — author a Business Requirements Document

A BRD is the first link in the artifact chain
([.specify/memory/constitution.md](../../../.specify/memory/constitution.md) Principle I). No
implementation code is written for a new feature until a BRD exists and a spec derives from it.

## Where BRDs live

```
specs/brds/BRD-<AREA>-<n>-<slug>.md
```

`<AREA>` is a stable, uppercase domain tag. The tags actually in use in this repo, taken from the
BRDs on disk: `AUDIT`, `AUTH`, `AUTOMATION`, `BILLING`, `INTEG`, `ISSUE`, `NOTIF`, `PROJ`, `RELEASE`,
`REPORT`, `REQ`, `TEST`. (`qc-link-backend` adds `QUALITY` for its own UI-only requirements — that
tag has no meaning here.) Reuse an existing tag before inventing a new one.

`<n>` is the next unused number **within that area** — append-only, never reused or renumbered.

```bash
ls specs/brds/ | grep -o 'BRD-<AREA>-[0-9]*' | sort -t- -k3 -n | tail -1
```

## Does this feature have a frontend half?

Ask this before writing anything else — it decides how much else needs to happen alongside this BRD.

- **Backend-only** (a job, an internal API, a data-integrity rule with no new screen): one BRD here,
  `sibling_repo: null` when the spec is later written.
- **Has a frontend half** (a screen, a form, a dashboard widget, anything a user looks at): say so
  explicitly in the report. The spec that comes from this BRD will need a **sibling spec** in
  `qc-link-backend/specs/<NNN>-<slug>/`, using the **same `NNN`** (design §5) and a paired GitHub
  issue (`/qc-issue`). Do not write the frontend's BRD from here — write one stub sentence pointing at
  this one if a human wants a record on that side, or let the frontend session write its own BRD
  against the same business intent. Never duplicate requirement text across repos; duplicates drift.

## Writing it

Start from [`.specify/templates/brd-template.md`](../../../.specify/templates/brd-template.md).

- **Business intent only.** No endpoints, no table names, no component names. If you catch yourself
  specifying a solution, that belongs in `spec.md`.
- **Requirements are observable outcomes** with a success measure: a number, a state, or a behavior
  someone can watch happen. "Improve performance" is not a requirement; "an audit export of 10k rows
  completes in under 30 seconds" is.
- **Sub-number every requirement**: `BRD-AUDIT-3.1`, `BRD-AUDIT-3.2`. Specs cite these exact ids.
- **Non-goals are mandatory.** They are what stops scope creep three weeks later.
- **Affected users** name real roles: Viewer, Developer, Tester, Project Owner, Super Admin
  (`.specify/memory/constitution.md` Principle VI) — say what each one needs.
- **Open questions**: mark a question **engineering-owned** when it does not block approval — that
  delegates it to whoever writes the spec, who resolves it and records it in Technical Decisions.
  Anything genuinely blocking goes to the user with a recommendation attached (Principle IX). Do not
  proactively surface non-blocking open questions once the BRD is written — raise them only if they
  end up blocking the spec.

## For existing behavior

A BRD written against something already shipped fills the **Current State** section with what the
system does today, with file references — read the code, do not assume. Say plainly which
requirements the current behavior already satisfies and which it does not, and title the eventual
spec `(As-Is Analysis)` with `status: Implemented` rather than `Draft` (`specs/README.md`).

## Finish

1. Write the file, then report: the BRD id, its requirements with priorities, whether the feature has
   a frontend half (and what that implies for the sibling spec), the open questions (with your
   recommendation for each), and what you deliberately left out of scope.
2. Offer the next step: `/speckit.specify` to derive a feature spec, or `/qc-issue` if the work is
   small enough to be a single ticket against an existing spec.
3. Do **not** create the GitHub issue from here — that happens once a spec exists.
