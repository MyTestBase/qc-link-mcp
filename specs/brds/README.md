# Business Requirement Documents — qc-link-mcp

BRDs are the **first link** in the QC-Link spec-driven development chain:

```
BRD  ──►  spec.md  ──►  plan.md  ──►  code  ──►  tests
```

The rules that make a BRD valid are in
[`../../.specify/memory/constitution.md`](../../.specify/memory/constitution.md).

## This repo has no BRDs of its own yet — and that is correct

**The BRD that authorizes this repository is `BRD-INTEG-2`, and it lives in `qc-link-backend`**:
`../../../qc-link-backend/specs/brds/BRD-INTEG-2-qc-link-mcp-server.md` — **Approved 2026-09-16**,
with no open questions, for the read surface (§2.1) and §2.3–§2.7. It authorizes that implementation.
Its §2.2 write detail is a later **Draft** amendment — see the cross-repo table below. Backend issue
[#96](https://github.com/innago-property-management/qc-link-backend/issues/96).

It is there because it was raised in a QC-Link-wide R&D pass alongside five backend-owned BRDs, and
because **BRD IDs are append-only and per-repo**: an `INTEG` BRD raised here would start again at
`BRD-INTEG-1` and collide in meaning with the backend's.

**Read that file before doing anything in this repo.** Its §7 settles the four decisions that shape
every design choice here — self-hosted, stdio, REST-not-Postgres, own repo — and its §8 records what
the deleted `qc-link-backend-mcp` shell contained, so the audit finding stays legible now that the
directory is gone.

## When to raise one here instead

When a business requirement is **genuinely MCP-only** — the backend has no half of it. Then:

- Use `../../.specify/templates/brd-template.md`, or run `/qc-brd` **in this repo**.
- **Start a fresh area code.** Do not reuse `INTEG`; the backend owns that sequence and this repo
  cannot see its numbering to continue it safely.
- Naming: `BRD-<AREA>-<n>-<kebab-slug>.md`. IDs are append-only — never renumber, never reuse. A
  withdrawn requirement is marked `[WITHDRAWN]`, not deleted.

## Index

| BRD | Title | Status |
|---|---|---|
| _none yet_ | — | — |

## Cross-repo

| BRD | Where it lives | Governs |
|---|---|---|
| `BRD-INTEG-2` | `qc-link-backend/specs/brds/` | This entire repository. **1.2.4** (as of 2026-10-20): §2.1 (read) and §2.3–§2.7 **Approved** — feature 106 implements §2.1. The §2.2 write amendment (§3.1, `BRD-INTEG-2.2.1`–`2.2.10`, §11 W0–W5) is **Draft**: W0/W1 start only after features 122 and 108 FE are complete (D-W1, decided), and the §3.1 detail is not authorized until the owner confirms **D-W3–D-W6** and re-approves |
| `BRD-INTEG-7` | `qc-link-backend/specs/brds/` | Scoped, expiring PATs; MCP over PAT; multi-instance profiles; **npm publishing** (the vehicle for 106's `T5.3`). **1.2.3, Draft** (as of 2026-10-20): decided D-1/2/3/6/7/10 (unscoped `qc-link-mcp` on public npmjs with provenance, repo made public); **D-4, D-5, D-8, D-9, D-11 are defaults awaiting owner confirmation**. Not yet implemented |
| `BRD-AUTOMATION-2` | `qc-link-backend/specs/brds/` | Corpus reconciliation — **a consumer of this server**, not part of it. Approved 2026-09-16 with 2 questions still open, one of which is whether it needs a UI at all |
