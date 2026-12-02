# Tasks: <Feature Title>

**Feature**: `<NNN>-<slug>` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#<n>

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` ≥80% on
changed files (vitest) · `integration` tools driven against a real running QC-Link API · `bdd`
scenario in manual_tests_bdd.md · `k6` `[~]` here, no HTTP surface of its own · `e2e` `[~]` always,
no UI · `live` exercised **through a real MCP client** against a running QC-Link (Constitution
Principle V — **required before commit/push**) · `deploy` closed after merge and here means
**release**: a tagged release, installed from the published artifact on a machine that is not your
working tree, smoke-checked through a real MCP client, naming the QC-Link version it needs

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** ·
`[!]` blocked, needs a human, reason required

Tasks marked **[P]** may run in parallel (different files, no shared state).

---

## Phase 1: <name>

- [ ] **T1.1** <task — one coherent change, roughly one commit> — `FR-1`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files: `src/…`
  - evidence:

- [ ] **T1.2 [P]** <task> — `FR-2`, `NFR-1`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files:
  - evidence:

- [ ] **T1.V** Phase verification — `/qc-gate` full run, confirm `FR-1`, `FR-2` demonstrably met
  - evidence:

## Phase 2: <name>

- [ ] **T2.1** <task> — `FR-3`
  - [ ] spec · [ ] impl · [ ] unit · [ ] integration · [ ] bdd · [~] k6 (N/A: the MCP server exposes no HTTP surface of its own) · [~] e2e (N/A: qc-link-mcp has no UI surface) · [ ] live · [ ] deploy
  - files:
  - evidence:

- [ ] **T2.V** Phase verification
  - evidence:

---

## Requirement coverage

Every requirement in the spec appears against at least one task. Orphans are spec or plan defects.

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1, T1.V |
| FR-2 | T1.2 |
| NFR-1 | T1.2 |

## Status

Derived from the checkboxes above, never asserted (Constitution, Principle VIII):
no `[x]` → new · some `[x]` → in_progress · all applicable gates `[x]` → complete
