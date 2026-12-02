# specs/ — Business Requirements & Feature Specifications

Everything in the artifact chain that is not code lives here. The rules that make these artifacts
valid are in [.specify/memory/constitution.md](../.specify/memory/constitution.md); this file only
says *where things go*.

```
specs/
  brds/                              business intent — the "why"
    BRD-<AREA>-<n>-<slug>.md
    feasibility/<topic>.md           product-owner R&D output
  functional/                        the test-design layer — the "how do we know"
    <module>/functional-cases.md     per-module black-box case suites (FC-<MODULE>-<n>)
  <NNN>-<slug>/                      one feature — the "what" and "how"
    spec.md                          the acceptance contract  (required)
    plan.md                          phased approach          (required)
    tasks.md                         gated tasks              (required)
    manual_tests_bdd.md              BDD gate scenarios       (required at gate 5)
    research.md                      optional
    quickstart.md                    optional
    contracts/                       the QC-Link API surface this feature consumes
    checklists/                      requirements.md and other review checklists
```

There is **no `specs/api/`** here. That directory exists in `qc-link-backend`, which *owns* the API
contract; this repo *consumes* it. A feature's `contracts/` folder records which endpoints its tools
call and what they do when one refuses — it does not define them.

## The chain

```
BRD  ──►  spec.md  ──►  plan.md  ──►  tasks.md  ──►  code  ──►  tests
BRD-*     FR-*/NFR-*     phases       T<phase>.<n>   (impl)    titles cite FR-*
```

Code with no `FR-*` behind it is unauthorized scope. An `FR-*` with no test is an incomplete task.

## Where this repo's BRDs live — read this before writing one

**`BRD-INTEG-2`, which authorizes this repository's existence, lives in `qc-link-backend`**, not
here: `../qc-link-backend/specs/brds/BRD-INTEG-2-qc-link-mcp-server.md`.

That is deliberate. It was raised as part of a QC-Link-wide R&D pass whose other five BRDs are all
backend-owned, and splitting one out would have separated it from the `INTEG` numbering sequence it
belongs to. **BRD IDs are append-only and per-repo**, so an `INTEG` BRD raised here would start at
`BRD-INTEG-1` and collide in meaning with the backend's existing one.

**Consequence**: until this repo has a BRD of its own, `specs/brds/` holds only `feasibility/`
output. When a genuinely MCP-only business requirement appears — one the backend has no half of —
raise it here and start a fresh area code rather than reusing `INTEG`.

## Cross-repo features

A feature that spans repos uses **one shared `NNN`** in each, linked by the `sibling_repo` /
`sibling_spec` / `sibling_issue` front-matter keys. **FR namespaces are per-repo** — every half
numbers from `FR-1`, and a cross-repo reference is fully qualified: `042-backend:FR-3`.

`create-new-feature.sh` allocates `NNN` by **discovering** peer `qc-link-*` repos beside this one.
See `CLAUDE.md` → *Feature numbering* for why that is a fix rather than the original design.
