# Implementation Plan: <Feature Title>

**Feature**: `<NNN>-<slug>` · **Spec**: [spec.md](./spec.md) — must be `Approved` before any task starts
**Branch**: `feat/<NNN>-<slug>` · **Issue**: innago-property-management/qc-link-mcp#<n>

## Constitution check

Confirm before planning (Constitution, `.specify/memory/constitution.md`):

- [ ] Spec is `Approved`, every FR has a mechanically checkable AC
- [ ] Tenant isolation addressed for every new query (Principle VI)
- [ ] The QC-Link role each new tool's endpoints already require is stated, and the tool
      surfaces a refusal rather than masking it (Constitution VI)
- [ ] No database access of any kind is introduced (Constitution VI/VII)
- [ ] No new import reaching across the repo boundary into `sibling_repo` (qc-link-frontend)
- [ ] Gate applicability decided per task, with reasons for every `[~]`

Violations that cannot be avoided go in **Complexity Tracking** below, with the justification.

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | mcp / backend (peer) / both |
| New dependencies | <name + why, or none> |
| New QC-Link API endpoints required | yes / no — if yes, the backend half must land first |
| Feature flag | <name, or none> |
| Rollback | <how this is undone> |

## Architecture

How the change fits the existing layering — route → middleware → controller → service → repository
tool → client → mapper here (Constitution VII). Name the actual files.

## Phases

Each phase is a **shippable, reviewable slice** — one coherent vertical of behavior, not a layer.

### Phase 1 — <name>
**Goal**: <what is demonstrably true when this phase closes>
**Requirements**: FR-1, FR-2

### Phase 2 — <name>
**Goal**:
**Requirements**: FR-3, NFR-1

## Test strategy

| Gate | Approach for this feature |
|---|---|
| unit | <what is unit-tested, and where> |
| integration (API) | <which endpoints, which roles, which failure paths> |
| bdd | <which journeys need a human> |
| k6 (API perf) | `[~]` here — no HTTP surface of its own |
| e2e (UI) | <which screens and flows> |
| live | <what will be exercised against the running app, incl. the negative path> |
| deploy | <image tag, ArgoCD sync check, smoke check, runbook cited> |

## Complexity tracking

Only for a constitution violation that could not be avoided.

| Violation | Why it is necessary | Simpler alternative rejected because |
|---|---|---|
|  |  |  |

## Deferred / descoped

| Item | Requirement | Reason | Decided by |
|---|---|---|---|
|  |  |  |  |
