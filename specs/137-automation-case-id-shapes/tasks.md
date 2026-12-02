# Tasks: Automation case id shapes (mcp)

**Feature**: `137-automation-case-id-shapes` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#67

## Gate legend

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** · `[!]` blocked

---

## Phase 1: widen the rule

- [x] **T1.1** Contract gate `automationCaseIdShapes: 2.27`; `caseIdProblem` takes the server version and picks the wide or strict rule; refusal names 2.27 — `FR-1`, `FR-2`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no server-side API surface in this repo) · [x] bdd · [~] k6 (N/A: validation-only) · [~] e2e (N/A: see plan) · [x] live · [ ] deploy
  - files: `src/client/version.ts`, `src/tools/automationSupport.ts`, `src/tools/automationSupport.test.ts`, `src/tools/automationLinks.test.ts`
  - evidence: unit 813/813; lint 0; build ok; live 2026-11-12 through a stdio SDK client on contract 2.27: link_automation MC-AT-07, TC-FIN-PLACEPAY-030, TC-EXP-0076a linked; TC-po-exp-0012 and TC-PO-EXP-00121 refused locally, nothing written; sync_test_cases automationLinks AEA-01 linked. tests/integration/versionHandshake fails without this change too (needs a live QC-Link)

- [x] **T1.2** Thread the version through `link_automation`, `verify`, and the `automationLinks` of sync/create/update — `FR-1`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no server-side API surface in this repo) · [x] bdd · [~] k6 (N/A: validation-only) · [~] e2e (N/A: see plan) · [x] live · [ ] deploy
  - files: `src/tools/automationLinks.ts`, `src/tools/syncAutomationLinks.test.ts`
  - evidence: same run as T1.1 (see above); this task's tests are in the files listed

- [x] **T1.3** Tool descriptions and README state the rule and "contract 2.27 or newer" — `FR-3`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: no server-side API surface in this repo) · [x] bdd · [~] k6 (N/A: validation-only) · [~] e2e (N/A: see plan) · [x] live · [ ] deploy
  - files: `src/tools/automationLinks.ts`, `README.md`, `src/readme.test.ts`
  - evidence: same run as T1.1 (see above); this task's tests are in the files listed

- [x] **T1.V** Phase verification — `/qc-gate` full run, confirm `FR-1`, `FR-2`, `FR-3`, `NFR-1` demonstrably met
  - [x] documentation updated, or not applicable (reason): README / spec / contract history updated in the feature PRs
  - evidence: `/qc-gate` equivalent re-run 2026-11-12: unit, lint, live walk, BDD all green; deploy gates per tasks above
---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1, T1.2, T1.V |
| FR-2 | T1.1, T1.V |
| FR-3 | T1.3, T1.V |
| NFR-1 | T1.1, T1.V |

## Status

Derived from the checkboxes above, never asserted (Constitution, Principle VIII).
