# Implementation Plan: MCP Personal Access Token Handling

**Feature**: `124-pat-token-handling` · **Spec**: [spec.md](./spec.md) — `Approved`, v0.2.0
**Branch**: `feat/124-pat-token-handling` · **Issue**: innago-property-management/qc-link-mcp#21
**Siblings**: backend `qc-link-backend#601` (merged, contract 2.5) · frontend `qc-link-frontend#314`
**Functional cases**: [`../functional/token-handling/functional-cases.md`](../functional/token-handling/functional-cases.md) — 72 cases

## Constitution check

- [x] Spec is `Approved` — owner approval 2026-10-26 (spec 0.2.0). Every FR has a mechanically checkable AC (10 FR / 3 NFR, 56 ACs)
- [x] **No database access** — nothing here touches one; the only new dependency on the outside is three HTTP reads
- [x] Access is exactly the authenticated user's access — the permission guard is advisory, QC-Link's `403 TOKEN_READ_ONLY` is the authority (spec TD-5, §10)
- [x] Never mask a refusal — every 401/403/409/429 stays an error result; only a 429 is waited on (TD-8)
- [x] Never log the token — NFR-1 makes this a test over every new output path
- [x] No `any`; the introspection and discovery bodies are parsed into declared types with narrowing, not cast
- [x] No import from a peer repo — the checksum algorithm is **copied**, which Principle VII allows, and its dependency on the backend is recorded in the spec
- [x] Gate applicability decided per task, with reasons for every `[~]`

No complexity-tracking entries.

## Technical context

| Aspect | Decision |
|---|---|
| Repos touched | `qc-link-mcp` only. Depends on `qc-link-backend` 124, **merged and live** (contract 2.5) |
| New dependencies | **None.** `node:crypto` for the checksum; the runtime's `fetch` for HTTP |
| New QC-Link API endpoints required | No — both are live: `GET /users/me/tokens/current`, `GET /.well-known/qc-link.json` |
| Feature flag | None. A new variable (`QC_LINK_URL`) is optional; nothing existing changes meaning |
| Rollback | Run the previous release. No data, no deployment |
| Minimum QC-Link for full behaviour | **API contract 2.5.** Below it the server starts and reports permission/expiry as unknown (FR-2 AC-2.4) |

## Architecture

The layers do not change. The additions sit where each belongs:

```
server.ts   startup: config → discovery → version → introspection → banner + instructions
   │
tools/      unchanged. A future write tool calls the guard before building a request
   │
client/     NEW  token.ts          shape + checksum, pure, no I/O          (FR-1)
            NEW  discovery.ts      /.well-known fetch, origin rules        (FR-8)
            NEW  introspection.ts  the "who am I" call → TokenFacts        (FR-2, FR-3)
            NEW  writeGuard.ts     requireWritePermission(facts)           (FR-4)
            EDIT errors.ts         classifyFailure takes body code + facts (FR-5, FR-6)
            EDIT QcLinkClient.ts   429 wait/retry for GET, reads code/headers (FR-7)
            EDIT version.ts        contract feature 'tokenIntrospection' = 2.5 (FR-9)
config.ts   EDIT: QC_LINK_URL, shape check, trimmed token               (FR-1, FR-8)
```

### The decisions that matter

**1. What the server *knows* is a value, not a global.** Introspection produces an immutable `TokenFacts`
(`permission`, `expiresAt`, `isLegacy`, company, owner name — or `unknown` for each). It is handed to
`QcLinkClient` at construction, as the contract version already is. `classifyFailure` takes it as an
argument, so "say *expired* only if the learned expiry has passed" (FR-5) is a pure function of two inputs
and is unit-testable with no network and no clock besides an injected `now`.

**2. The origin never moves.** Discovery returns an `apiUrl`; the plan takes only its **path** and joins it
to the configured origin (TD-2). There is no code path where a value from an unauthenticated response
becomes the host the bearer token is sent to. That also neutralises `qc-link-backend#610`.

**3. Startup order is fixed and each step has one failure meaning** (TD-12):

| Step | Fails with | Startup |
|---|---|---|
| shape check (no I/O) | message naming the defect, no token | refuse |
| discovery (best effort) | note in the report | continue |
| `/api/version` | 106 FR-12 messages | refuse if incompatible |
| introspection (only if ≥ 2.5) — 401 | FR-5 message | **refuse** (TD-7) |
| introspection — 5xx / malformed | "could not verify the token" | continue, facts unknown |
| introspection — network | same as version's "unreachable" | refuse (already caught by version) |

**4. Only a 429 is waited on.** The wait/retry lives in `QcLinkClient.get` and nowhere else; it has an
injectable sleep so tests take milliseconds and assert the exact delay (FR-7). No other status reaches the
retry branch — asserted by iterating every status class.

**5. The write guard is a function, not a policy.** `requireWritePermission(facts)` returns a typed
failure of kind `token_read_only` or nothing. It is called by no tool yet (106 FR-14: the client has no
write method). The first write feature (`BRD-INTEG-2.2` W0) must call it before building a request; that
obligation is recorded here and in the guard's own comment so it is not rediscovered later.

## Phases

### Phase 1 — Configuration, token shape and discovery
**Goal**: a bad token is refused locally with a safe message; the address can come from either variable.
**Requirements**: FR-1, FR-8, NFR-1
**Exit**: FC-TOK-1…22 green; no token substring in any output.

### Phase 2 — Refusals, retry and the write guard
**Goal**: every token-related status says what happened and what to do, claiming only what is known.
**Requirements**: FR-4, FR-5, FR-6, FR-7, NFR-1
**Exit**: FC-TOK-23…46 green; every status class other than 429 is shown never to retry.

### Phase 3 — Startup introspection and the report
**Goal**: the server learns the token's permission and expiry, warns, and tells the assistant.
**Requirements**: FR-2, FR-3, FR-9, NFR-2, NFR-3
**Exit**: FC-TOK-47…57 and 69…72 green; the 106 suites still green (NFR-3).

### Phase 4 — Documentation, live walk and release facts
**Goal**: the README is true, the whole journey is walked through a real MCP client, and the release says
which QC-Link it needs.
**Requirements**: FR-10, FR-9 AC-9.4, NFR-3
**Exit**: BDD scenarios walked; gate 8 evidence incl. the role-refusal negative path; gate 9 waits on
`qc-link-mcp#15` (first release) and says "QC-Link contract ≥ 2.5".

## Risks

| Risk | Mitigation |
|---|---|
| `Retry-After` is absent on a real 429 | Body `retryAfter` fallback (FR-7 AC-7.2); confirm against a live 429 at gate 8 |
| The checksum rule changes in the backend | Recorded as a dependency in the spec; the checksum fixtures in `token.test.ts` are generated by the backend's own algorithm and would be re-derived |
| A 7-day default token warns for its whole life (TD-6) | Surfaced to the owner; remedy is a backend `createdAt` field, not a client workaround |
| `#610` leaves dev/prod advertising `localhost` | TD-2: discovery cannot move the origin; warning only |
| Some MCP clients hide stderr, so a refuse-to-start (TD-7) is invisible | Flagged for the owner; the alternative is degraded mode |
| Gate 8 negative path: no Viewer/Read token on every machine | A **read** token (created in QC-Link) is the natural negative: its introspection reports `read`; the guard path is unit-level until W0 gives a write tool |

## Complexity tracking

None.
