# Tasks: MCP Automation Links, Coverage and Status-vs-Link Warnings

**Feature**: `136-mcp-automation-links` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Issue**: [qc-link-mcp#62](https://github.com/innago-property-management/qc-link-mcp/issues/62)

## Gate legend

`spec` approved & requirement re-read · `impl` build + lint green at zero warnings · `unit` vitest ·
`integration` tools driven against a real running QC-Link API · `live` exercised through a real MCP
client against a running QC-Link (Principle V, required before push) · `deploy` not pursued (owner ruling 2026-11-04).

`[ ]` pending · `[x]` done, evidence recorded · `[~]` not applicable, **reason required** · `[!]` blocked, needs a human, reason required

One task per commit: `<type>(mcp): <summary> [T<phase>.<n>]`.

---

## Phase 1: Foundations

- [x] **T1.1** — `FR-2, FR-6, FR-7, NFR-2` — `automationSupport.ts`: the case-id rule (one constant), registered-repository and link loaders, the link view, the `automationLinks` schema, `statusWarnings` (warn only), `ensureLinks` (validate whole payload first, read links once, one POST per link needed; a failure is reported, never thrown)
`src/tools/automationSupport.ts`, `src/tools/automationSupport.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; exercised by the tools' unit tests, the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint 0 warnings · unit 33/33 in automationSupport.test.ts (2026-11-11)

- [x] **T1.2** — `FR-3, NFR-2` — `QcLinkWriteClient.delete` also accepts exactly `/projects/{id}/test-cases/{uuid}/automation-links/{uuid}`; every other path is still refused locally; the write guard still runs first
`src/client/QcLinkWriteClient.ts`, `src/client/QcLinkWriteClient.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: covered by T2.3; client walk owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")

## Phase 2: The tools
  - evidence: tsc clean · eslint 0 warnings · unit: src/client 163/163 (QcLinkWriteClient.test.ts 44, +19 for the link-delete allowlist) (2026-11-11)

- [x] **T2.1** — `FR-1, FR-4, FR-8, NFR-3` — `list_automation_links` (a case by id / key / sourceId, or the project; bounded at 100 rows; counts unverified; warnings for a case); coverage and gaps through `qc_link_read` with the paths in its description; `MAX_DEFAULT_TOOLS` 16→17, `registry.test.ts` and spec 106 AC-9.1 amended
`src/tools/automationLinks.ts`, `src/tools/automationLinks.test.ts`, `src/tools/registry.ts`, `src/tools/registry.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint 0 warnings · unit 711/711 (41 files; 12 new in automationLinks.test.ts) · spec 106 0.3.2 validates (2026-11-11)

- [x] **T2.2** — `FR-2, FR-8, NFR-2` — `link_automation`: exactly one case selector, id rule refused locally, slug checked against the registered list, idempotent by reading the case's links, QC-Link's refusal as received
`src/tools/automationLinks.ts`, `src/tools/automationLinks.test.ts`, `src/tools/writeRegistry.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint 0 warnings · unit 722/722 (41 files; +11 link_automation tests, writeSurface/report counts updated) (2026-11-11)

- [x] **T2.3** — `FR-3, FR-8` — `unlink_automation`: one link per call, found by repository and id, absent is a statement not an error, the case and its status untouched; `writeSurface.test.ts` AC-6.4 amended; spec 128 AC-6.4 amended
`src/tools/automationLinks.ts`, `src/tools/automationLinks.test.ts`, `src/writeSurface.test.ts`, `specs/128-mcp-write-surface/spec.md`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint 0 warnings · unit 728/728 (41 files; +6 unlink_automation tests; writeSurface AC-6.4 now allows exactly two deleting tools) · spec 128 0.4.0 validates (2026-11-11)

- [x] **T2.4** — `FR-5, FR-8, NFR-2` — `verify_automation_links`: QC-Link's figures unaltered, an unreadable repository reported as not checked with its reason and "no link state changed", stale links listed by case key and automation id up to a bound
`src/tools/automationLinks.ts`, `src/tools/automationLinks.test.ts`, `src/tools/writeRegistry.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")

## Phase 3: Links travel with cases
  - evidence: tsc clean · eslint 0 warnings · unit 736/736 (41 files; +8 verify_automation_links tests; write registry now 17) (2026-11-11)

- [x] **T3.1** — `FR-6, FR-7, NFR-1` — `automationLinks` on `create_test_case` and `update_test_case`: validated before any write, the case is written first, outcomes per link, never removes, warnings on the result, a call without it unchanged
`src/tools/testCaseWrites.ts`, `src/tools/testCaseWrites.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint 0 warnings · unit 754/754 (41 files; +12 create/update automationLinks tests, +6 plan/apply helper tests) (2026-11-11). Warnings accompany a write only when the call names automationLinks (AC-6.7 wins over reading FR-7 as 'every write')

- [x] **T3.2** — `FR-6, FR-7, NFR-1` — `automationLinks` on each `sync_test_cases` case: validated for the whole payload before the sync, applied after it settles, the preview lists what each case would gain, a re-sync reports `unchanged`, failed cases get no links
`src/tools/syncTestCases.ts`, `src/tools/syncTestCases.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; the client walk is owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")

## Phase 4: Docs and gates
  - evidence: tsc clean · eslint 0 warnings · unit 764/764 (42 files; +10 in syncAutomationLinks.test.ts) (2026-11-11). Applied as a post-pass after either sync path; a case lookup by source label per case that names links (NFR-1 amended in spec 0.2.1)

- [x] **T4.1** — `FR-8, NFR-3` — README (the tool lists, the access-scope section, the `automationLinks` argument), CLAUDE.md (tool counts and current-state lines), `readme.test.ts` and the tool-count tests
`README.md`, `CLAUDE.md`, `src/readme.test.ts`, `src/writeSurface.test.ts`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: documentation) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")
  - evidence: tsc clean · eslint . 0 warnings · unit 770/770 (42 files; +6 documentation tests in readme.test.ts) (2026-11-11)

- [x] **T4.2** — `FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, NFR-1, NFR-2, NFR-3` — the full local gate run: typecheck, build, lint at zero warnings, unit, spec validation; evidence recorded here
`specs/136-mcp-automation-links/tasks.md`
  - gates: [x] spec · [x] impl · [x] unit · [~] integration (N/A: needs a running QC-Link and token; client walk owed in #64) · [!] live (blocked: not walked through a real MCP client — owner waiver 2026-11-11 in session, owed in qc-link-mcp#64; the API behaviour the tool relies on was confirmed on dev, see "Live evidence")

---

## Gate 9 — owner ruling

Gate 9 (a tagged release) is not pursued (owner ruling 2026-11-04). No release, npm publish or public repo.
  - evidence: typecheck OK · build OK · lint 0 warnings · unit 770/770 (42 files) · spec:validate PASS for 136 (0 errors; 1 warning: no functional case suite yet), 128, 106 · spec:validate:all 6/6 fixtures. Integration (tests/integration) not run: needs a running QC-Link and a token (2 files fail with 'Connection closed' on main as well, 28 skipped). OWED to the main session: the live walk (every task's live gate), the BRD-INTEG-2 1.3.2 amendment in qc-link-backend, the functional case suite (/qc-functional)

## Merged and closed out (2026-11-11)

Merged as #63 (`1578c297`, 2026-11-11); issue #62 closed. `BRD-INTEG-2` 1.5.0 (backend #747, merged 2026-11-11) records `BRD-INTEG-2.2.11` and the second delete exception, so the owed 1.3.2 amendment is done. Gate 9 is not pursued (owner ruling 2026-11-04): no deploy evidence applies.

## Live evidence (limited, 2026-11-11)

Owner ruling 2026-11-11 (in session): limited live testing, and the walk through a real MCP client is **waived and registered as a follow-up, qc-link-mcp#64**. Every task's `live` gate is therefore `[!]`, never `[x]`: the tools themselves were **not** invoked through a client. Constitution Principle IV forbids `[~]` for gate 8.

What was run instead, on dev `inn-fun-cases`, through a signed-in browser session (not the MCP tools): the API behaviour the tools assume. A duplicate link answers 409 with no `code` in the body (the tools treat it by status); a bad or 3-digit id answers 422 `AUTOMATION_CASE_ID_INVALID`; an unregistered repository answers 422 `AUTOMATION_REPOSITORY_NOT_REGISTERED`; add then read then remove then read on a scratch case behaved as expected and `automationStatus` stayed `not_automated`; the scratch case was deleted (404 afterwards). Verify on `innago-playwright` returned `1 valid, 0 stale`.

## Still owed

- **Live walk through a real MCP client** (qc-link-mcp#64): `list_automation_links` (project and case), `link_automation` (idempotent repeat, an off-rule id, an unregistered slug), `automationLinks` on `create_test_case` / `update_test_case` / a small `sync_test_cases` (and its preview), `verify_automation_links`, `unlink_automation`, and the read-token and Viewer refusal paths. Use a scratch case and clean up.
- **Functional case suite** for feature 136 (`specs/functional/`, `/qc-functional`) — `validate-spec.sh` warns it is absent.

## Status

Derived from the checkboxes above (Principle VIII): every task T1.1–T4.2 is `[x]` for spec, impl and unit; every `live` gate is `[!]` (waived by the owner, owed in #64); gate 9 is not pursued. Spec status `Implemented` 0.2.2 by owner ruling 2026-11-11.
