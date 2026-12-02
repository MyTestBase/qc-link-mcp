# Tasks: Validator Fixture — Good

**Feature**: `900-validator-fixture-good` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

## Phase 1: Health endpoint

- [x] **T1.1** Add the health endpoint and its database probe — `FR-1`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 · [~] e2e (N/A: backend has no UI surface; the paired frontend feature covers e2e) · [x] live · [x] deploy
  - files: `src/routes/health.routes.ts`, `src/services/health.service.ts`
  - evidence: build+lint green; `src/tests/health.test.ts` 92% on changed files; integration green; bdd scenario HEALTH-1; live 200 and 503 both observed; deployed image `qc-link-backend:fixture`

- [x] **T1.2** Record the health probe in the operations runbook — `FR-1`
  - [x] spec · [x] impl · [x] unit · [x] integration · [x] bdd · [~] k6 (N/A: documentation change only) · [~] e2e (N/A: backend has no UI surface; the paired frontend feature covers e2e) · [~] live · [x] deploy
  - files: `features-docs/health.md`
  - evidence: runbook section added and reviewed

## Requirement coverage

| Requirement | Task(s) |
|---|---|
| FR-1 | T1.1, T1.2 |
