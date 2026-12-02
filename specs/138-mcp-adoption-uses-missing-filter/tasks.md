# Tasks: The adoption pass asks QC-Link for cases without a source ID (MCP)

**Feature**: `138-mcp-adoption-uses-missing-filter` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: innago-property-management/qc-link-mcp#70

## Gate legend

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** · `[!]` blocked

---

## Phase 1: narrow the read

- [x] **T1.1** Contract entry `caseSourceIdMissingFilter` (2.28), `NEWEST_USED_CONTRACT` 2.28, narrowed read in `scanForAdoption`, unit tests — `FR-1`, `FR-2`, `NFR-1`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: the suite needs a QC-Link on 2.28; the live walk covers it) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live · [!] 9 (gate 9 not pursued — owner ruling 2026-11-04)
  - files: `src/client/version.ts`, `src/tools/caseSupport.ts`, `src/tools/syncServer.test.ts`, `src/client/version.test.ts`
  - evidence: unit 798/798 (6 new; 3 stale assertions fixed (newest contract 2.28; 135 five-capabilities test; `readme.test` next-free-number now a pattern — it was already failing on main since 137)); lint `--max-warnings 0` clean; build green | live 2026-11-12 through a real MCP client (`@modelcontextprotocol/sdk` stdio client on `dist/index.js`) against the local backend on contract 2.28 (feature 138 backend branch), project of 2,203 `source:`-labelled cases of which 3 had no source ID (walk data removed afterwards): BEFORE (main build) `sync_test_cases` → isError, "This project holds more than 2000 cases labelled "source:…" … nothing was synced" (the reported error, reproduced); AFTER → no error, adopted 3, created 1, unchanged 2, failed 0; startup message "speaks API contract 2.28 … (filters built against 2.28)"; negative path: a read-only token is offered 17 tools, `sync_test_cases` not among them, and a direct call is refused "Tool sync_test_cases not found"; the 2.27 path and the over-cap refusal are covered by unit tests

- [x] **T1.2** Refusal wording on both paths — `FR-2`, `FR-3`
  - [x] spec · [x] impl · [x] unit · [~] integration (N/A: as T1.1) · [x] bdd · [~] k6 (N/A: no HTTP surface of its own) · [~] e2e (N/A: no UI) · [x] live (the BEFORE text above is the 2.27-style wording) · [!] 9 (not pursued)
  - files: `src/tools/caseSupport.ts`, `src/tools/syncServer.test.ts`
  - evidence: unit — on 2.28 the refusal says "that have no source ID"; on 2.27 it names contract 2.28 as lifting the limit; both keep "backend backfill"

- [x] **T1.V** Phase verification — `/qc-gate` full run; docs updated (CLAUDE.md state; spec 134 FR-7 cross-note is owed and needs the owner's re-approval of 134)
  - [x] documentation updated: spec, plan, tasks and CLAUDE.md
  - evidence: unit 798, lint zero warnings, build, live walk through a real MCP client (T1.1); backend 138 deployed to dev 2026-11-12 (`GET /api/version` → 2.28). Owed: the same client walk against dev with a dev token; spec 134 FR-7 re-approval

---

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1, T1.V |
| FR-2 | T1.1, T1.V |
| FR-3 | T1.2, T1.V |
| NFR-1 | T1.1, T1.V |

## Status

Derived from the checkboxes above, never asserted (Constitution, Principle VIII).
