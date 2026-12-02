---
feature: "124"
slug: pat-token-handling
version: 0.2.0
status: Approved          # Draft → Review → Approved → Implemented → Deprecated. A human sets Approved.
brd_sources: [BRD-INTEG-7, BRD-INTEG-8]
repo_role: mcp
sibling_repo: qc-link-backend
sibling_spec: ../qc-link-backend/specs/124-personal-access-token-management/spec.md
sibling_issue: innago-property-management/qc-link-backend#601
owner: vishal.tyagi@taazaa.com
last_updated: 2026-10-26
approved_by: vishal.tyagi@taazaa.com
approved_on: 2026-10-26
---

# Specification: MCP Personal Access Token Handling

> Written for business stakeholders. **WHAT** users need and **WHY**.
> Implementation may not begin until `status: Approved` (Constitution, Principle III).
> **Status `Approved`** — owner approval 2026-10-26 ("approved MCP 124, i agree with your recommendation"):
> every decision flagged *"flag for review"* in §4 is confirmed as written, with the TD-6 amendment below.

**Paired work under the same number `124`**: backend
[`qc-link-backend#601`](https://github.com/innago-property-management/qc-link-backend/issues/601) (merged,
live, API contract **2.5**) and frontend
[`qc-link-frontend#314`](https://github.com/innago-property-management/qc-link-frontend/issues/314) (the
Settings → API tokens tab). This repo's tracking issue is `qc-link-mcp#21`. FR numbers are per-repo; a
cross-repo reference is fully qualified, e.g. `124-backend:FR-8`.

## 1. Overview

QC-Link now lets a user create **named personal access tokens** — each with an expiry of 7, 30, 90 days
or 1 year (default 7), a permission of *read* or *read-write*, and one company — at
`<QC-Link web address>/settings?tab=pat`. `BRD-INTEG-8.15` says that **the same token** a user creates
there must be what this MCP server uses, behaving identically: same owner access, same permission, same
expiry, same effect of revocation.

Today the server takes one token from `QC_LINK_TOKEN` and deliberately does nothing with it until the
first tool call (106 FC-MCP-9). It cannot say what permission the token has or when it ends; an expired,
a revoked and a mistyped token all read the same ("rejected… revoked, replaced, or copied
incompletely"); and the setup instructions describe a Profile-page flow that no longer exists
(`BRD-INTEG-8` §7.1 records exactly these gaps).

This feature makes the server **token-aware**:

- it checks the token's *shape* locally, before any request, and never repeats the token back;
- at startup it asks QC-Link what the token is (permission, expiry, company, owner) and tells the user
  and the assistant — and copes with a QC-Link too old to answer;
- it warns before the token runs out, and refuses a write on a read-only token **before** sending it
  (the guard the write surface, `BRD-INTEG-2` W0–W5, will build on);
- it turns every token-related refusal into a message that says what happened and what to do, claiming
  only what it actually knows (QC-Link deliberately makes expired, revoked and unknown tokens look the
  same — `124-backend` TD-6);
- it can find the right API address from a QC-Link address, and warns when QC-Link advertises a wrong
  one (known deployment gap, `qc-link-backend#610`).

BRDs satisfied: `BRD-INTEG-7.12` (the MCP server states who, where and with what scope it is acting) —
the single-instance parts; `BRD-INTEG-8.15` (the same token works for the public API and the AI
assistant integration); `BRD-INTEG-7` NFR-3 (existing configurations keep working). Phase **P3** of
`BRD-INTEG-7` §9, **in part** — §2 lists what is deliberately left for a follow-up.

## 2. Non-Goals

- **Named profiles** (`--profile`, a profiles file), **pinning an instance id**, **HTTPS-only
  enforcement**, and the `NODE_EXTRA_CA_CERTS` guidance — the multi-instance half of `BRD-INTEG-7` P3
  (`BRD-INTEG-7.13`, D-8, D-10). They are separable from token handling and want their own spec; see TD-9.
- **Write tools.** None are added. FR-4 builds only the *guard* they will call; `BRD-INTEG-2.2` W0–W5 stay
  sequenced as they are.
- **Creating, rotating or revoking tokens from the MCP server.** A token cannot manage tokens
  (`124-backend` TD-4); the server only points the user at the settings page.
- **Refreshing token facts during a session.** What the server learns at startup is what it uses until
  it is restarted; a rotated or replaced token needs a restart (documented, FR-10).
- **Hiding tools by permission.** Every read tool is a read; there is nothing to hide today. Registering
  write tools only for a read-write token is a constraint on the write features, not built here (TD-5).
- **Publishing to npm** (`qc-link-mcp#15`, `BRD-INTEG-7` P4). This feature is its prerequisite
  (`BRD-INTEG-7` D-9), not its vehicle.
- **A second credential, a fallback, or any retry of a refusal.** Hard rules 5 and 6 stand.

## 3. User Scenarios

### Primary flow
**As a** QA engineer (any role, any company), **I want** to paste the token I just created in QC-Link
into my assistant's MCP configuration and be told straight away whose token it is, what it can do and
when it ends, **so that** I never discover a bad or expiring token halfway through a conversation.

1. Given I created "MCP — laptop" (read-write, 30 days) in QC-Link and copied it, when I start the server
   with it, then the server tells me: connected to the named instance, as me (name and role), in my
   company, with **read-write** permission, ending on a stated date.
2. Given my token ends in 3 days, when I start the server, then the same banner carries a warning that
   names the date and the settings page.
3. Given I created a **read** token, when a write is attempted, then it is refused before anything is sent,
   and the message names the permission "read" and says to create a read-write token.
4. Given the token expired last night, when I start the server, then it tells me the token was rejected
   and that QC-Link does not say why — and, on a **later call in a session that began before expiry**,
   that it **expired on the date it learned earlier**.

### Edge cases
- Pasted with a trailing newline → accepted (trimmed). Pasted with a space inside, or cut short → refused
  locally with a message that never prints the token.
- A legacy token (`qclp_` + 64 hex, 69 characters) → accepted, flagged **Legacy** with its end date.
- A QC-Link older than contract 2.5 → the server still starts; it says permission and expiry are unknown.
- QC-Link rate-limits the token → the server waits as told, a bounded number of times, then reports it.
- QC-Link advertises `localhost` as its API address on a real domain (`#610`) → a warning, never a failure.

## 4. Technical Decisions

| # | Decision | Chosen | Alternatives rejected | Why | Source |
|---|---|---|---|---|---|
| TD-1 | Address configuration | **Keep `QC_LINK_API_URL`** (the full API root) exactly as today and **add `QC_LINK_URL`** (a QC-Link address, resolved by discovery). Either one is enough; `QC_LINK_API_URL` wins for requests when both are set | Replace `QC_LINK_API_URL` with `QC_LINK_URL` | Every existing configuration keeps working unchanged (`BRD-INTEG-7` NFR-3, `124-backend` NFR-3); the brief's `QC_LINK_URL` is delivered without breaking anyone | `BRD-INTEG-7` NFR-3 · user 2026-10-26 · **owner-confirmed 2026-10-26** |
| TD-2 | What discovery may change | Discovery supplies the **path** of the API root (`/api/v1`), the instance name and id, the API contract version and the token-creation link. **The origin requests go to is always the one the user configured.** A discovered API address on a different origin is a warning, never a destination | Use the discovered `apiUrl` verbatim | An unauthenticated response must never decide where the user's bearer token is sent (`BRD-INTEG-7.13`: a token only ever goes to its own instance). It also makes `#610` (advertised `localhost`) harmless | `BRD-INTEG-7.13` · assumed — **owner-confirmed 2026-10-26** |
| TD-3 | Where discovery is read | `<origin of QC_LINK_URL, or of QC_LINK_API_URL>/.well-known/qc-link.json`, best effort for the second case. Absent, unreadable or malformed → fall back, with a note; never fatal | Require discovery; skip it when only `QC_LINK_API_URL` is set | A QC-Link before 2.5 has no such document; a user who set only the API address still deserves the token-creation link when it exists | `124-backend` FR-12 · assumed |
| TD-4 | Token checksum | Validate the 6-character checksum locally on 75-character tokens (first six hex characters of the SHA-256 of everything before them); a 69-character legacy token has none | Length and prefix only | A truncated or mistyped paste is by far the commonest failure and the checksum catches it with no request. The backend also treats a wrong checksum as "a claim that is refused", so the two cannot disagree on a valid token. **If the backend ever changes the checksum, this check must follow — recorded as a dependency** | `124-backend` TD-3 · assumed — **owner-confirmed 2026-10-26** |
| TD-5 | Client-side permission guard | Advisory only: it refuses a write **when the learned permission is `read`**, before the call. When the permission is **unknown** (pre-2.5 QC-Link, introspection failed) it does **not** block — QC-Link decides and answers `403 TOKEN_READ_ONLY` | Block writes whenever permission is unknown; enforce here | This server enforces nothing and widens nothing (Principle VI): QC-Link is the authority and the guard only spares a round trip and gives a better message | Principle VI · assumed |
| TD-6 | Expiry warning | Warn when the remaining time is ≤ **min(7 days, 25 % of the token's lifetime)** when the token's `createdAt` is available from introspection (lifetime = `expiresAt` − `createdAt`); otherwise ≤ **7 days**. Once, in the startup banner and in the server's instructions to the assistant. Not on every tool result | Warn on every result; fixed 14 days (`BRD-INTEG-7` §9 sketch); fixed 7 days always | Per-result notices pollute data the model must read. A fixed 7 days would warn for the whole life of a default 7-day token; scaling by lifetime stops that once `createdAt` is known. Older QC-Link responses carry no `createdAt`, hence the 7-day fallback | user 2026-10-26 · owner approved 2026-10-26 |
| TD-7 | Startup outcome on a definitive 401 | **Refuse to start** (exit non-zero, message on stderr), like an incompatible contract version (106 FR-12) | Start in a degraded mode where every tool returns the message | Fail fast, consistent with FR-12. *Trade-off:* some MCP clients show only "server failed to start" and hide stderr; the degraded alternative would let the assistant relay the message. **Recommendation: refuse to start; revisit if QAs report the message is not visible** | 106 FR-12 · **owner-confirmed 2026-10-26** |
| TD-8 | 429 retry | Retry **GET requests only**, honouring `Retry-After` (seconds or HTTP date); falling back to the body's `retryAfter`; at most **2** retries; no single wait over **30 s**; if the demanded wait exceeds the cap, do not retry and report the wait. Never retry any other status | Never retry; retry indefinitely | A rate limit is capacity, not a refusal of access, so it is the one status where waiting is right — but a model cannot be left blocking. The body's `retryAfter` is the whole window, not the remaining time | `124-backend` FR-11 · assumed |
| TD-9 | Scope of "P3" | This spec covers token handling. Profiles, instance-id pinning, HTTPS-required and certificate guidance are **a separate follow-up spec** | One large spec | They are independent of the token and would double this spec; the owner should confirm the split. Recommendation: split | `BRD-INTEG-7` §9 P3 · **owner-confirmed 2026-10-26** |
| TD-10 | What the banner prints about the owner | Name, role and company name. **Not the email address** | Print the email | A banner goes to client logs that people paste into tickets | assumed |
| TD-11 | Where facts reach the assistant | The server's MCP `instructions` text, not a new tool | A `connection_info` tool | The registry cap is 15 and holds 14; `BRD-INTEG-7` §9 names instructions as the engineering-owned alternative | `BRD-INTEG-7` §9 P3 |
| TD-12 | Startup order | shape check → `/.well-known` (best effort) → `/api/version` (106 FR-12) → introspection **only if** the contract is ≥ 2.5 | Always call introspection | A pre-2.5 QC-Link would answer 401/404 for an unknown route; asking first by version keeps "too old to ask" distinct from "token rejected" | 106 FR-12 · `124-backend` NFR-3 |

## 5. Functional Requirements

### FR-1 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-7.12, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

Before any request is made, the server checks that the configured token looks like a QC-Link token and,
if it does not, refuses to start with a message that says what is wrong **without printing the token**.

**Acceptance criteria**
- AC-1.1 · A token of `qclp_` + 64 hexadecimal characters (69 characters) is accepted as a legacy token; `qclp_` + 64 hex + a correct 6-character checksum (75 characters) is accepted.
- AC-1.2 · A value that does not start with `qclp_`, is not 69 or 75 characters long, contains a non-hexadecimal character after the prefix, or contains whitespace inside it is refused before any network request, and the process exits non-zero.
- AC-1.3 · A 75-character token whose checksum is wrong is refused with a message that says it looks cut short or mistyped.
- AC-1.4 · Leading and trailing whitespace (including a newline) is removed before checking and is not an error.
- AC-1.5 · Each refusal message names the problem (prefix, length, characters, checksum) and points to the token-creation page; no message contains the token or any fragment of it (the length is not a fragment).
- AC-1.6 · A missing `QC_LINK_TOKEN` is still reported **by variable name** (106 AC-1.2 unchanged).

### FR-2 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-7.12, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

At startup the server asks QC-Link what the token is, remembers the answer for the session, and tells
both the user and the assistant.

**Acceptance criteria**
- AC-2.1 · Against a QC-Link on contract 2.5 or later, the server calls the token's own "who am I" endpoint once and records permission (`read` or `read_write`), expiry, status, Legacy flag, company and owner.
- AC-2.2 · The startup report (stderr) states the instance name (when known), owner name and role, company name, permission and expiry date; it does not contain the owner's email address or the token.
- AC-2.3 · The same facts are included in the server's MCP instructions to the assistant, so the assistant can answer "which QC-Link am I connected to and what can you do?".
- AC-2.4 · Against a QC-Link on a contract below 2.5 the server makes **no** introspection call, starts, and says that permission and expiry are unknown because this QC-Link predates token introspection (needs contract 2.5).
- AC-2.5 · If the introspection call fails with a server error or a malformed answer, the server starts and says that the token could not be verified; permission and expiry are treated as unknown (TD-5).
- AC-2.6 · If the introspection call answers 401, the server does not start (TD-7); the message follows FR-5.
- AC-2.7 · A Legacy token's report carries the word "Legacy" and its end date, and recommends creating a named token.

### FR-3 · v1.1 · Active
**Priority**: Must · **Source**: BRD-INTEG-7.12, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.2.0 (2026-10-26)

The user is warned before the token runs out.

**Acceptance criteria**
- AC-3.1 · When the remaining time is at or below the warning threshold, the startup report carries a warning naming the end date and the token-creation page; above it, the report carries the date but no warning. The threshold is `min(7 days, 25 % of the token's lifetime)` when introspection reports `createdAt`, else 7 days (TD-6).
- AC-3.2 · The warning is also present in the MCP instructions text; it is **not** appended to tool results.
- AC-3.3 · The remaining time is computed from the expiry QC-Link reported and this machine's clock; with no `createdAt`, an expiry exactly 7 days (168 hours) away warns, one second more does not; with `createdAt`, the same boundary applies at the computed threshold (a 7-day token warns from 42 hours remaining, a 30-day token from 7 days, a 1-year token from 7 days).
- AC-3.5 · A `createdAt` that is missing, unparseable or not before `expiresAt` is ignored and the 7-day threshold is used.
- AC-3.4 · When the expiry is unknown (FR-2 AC-2.4 / AC-2.5) no warning is invented.

### FR-4 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-7.12, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

A write on a token known to be read-only is refused **before** it is sent; this is the guard every future
write tool calls.

**Acceptance criteria**
- AC-4.1 · With a learned permission of `read`, the write guard returns a refusal that names the permission ("read") and says to create a read-write token at the token-creation page, and **no network request is made**.
- AC-4.2 · With a learned permission of `read_write`, the guard allows the call.
- AC-4.3 · With an unknown permission the guard allows the call (QC-Link decides — TD-5).
- AC-4.4 · The refusal is an error result of a distinct failure kind (not `refused`), so it is never presented as an empty or successful result.
- AC-4.5 · The client still has no method that issues a write; this feature adds the guard only (106 FR-14 unchanged).

### FR-5 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-8.15, BRD-INTEG-7.12 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

A 401 is reported as "the token was rejected" — and as "expired" **only** when the server already knew
the token's end date and it has passed.

**Acceptance criteria**
- AC-5.1 · A 401 when the learned expiry is in the past → the message says the token **expired**, with that date, and names the token-creation page.
- AC-5.2 · A 401 when the learned expiry is in the future, or is unknown → the message says QC-Link **rejected** the token and that QC-Link does not say why (expired, revoked, never valid and a deactivated owner look the same); it does **not** assert "revoked", "expired" or "unknown token".
- AC-5.3 · The message never contains the token.
- AC-5.4 · A 401 is never retried and no other credential is tried (hard rule 6).
- AC-5.5 · A 401 is returned as an error result, never as an empty collection (hard rule 5).

### FR-6 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-8.15, BRD-INTEG-7.12 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

The 403 and 409 answers that are specific to tokens are named for what they are.

**Acceptance criteria**
- AC-6.1 · A 403 whose body code is `TOKEN_READ_ONLY` → an error result naming the permission "read" and how to create a read-write token; it is not retried.
- AC-6.2 · A 403 whose body code is `TOKEN_CANNOT_MANAGE_TOKENS` → an error result saying a token cannot create, list, rotate or revoke tokens and that this is done in the web app.
- AC-6.3 · Any other 403 keeps its existing meaning (the account may not do this) and is not described as a token problem.
- AC-6.4 · A 409 whose body code is `WORKSPACE_MISMATCH` → an error result saying the token acts only in one company, naming it (the company name learned at startup, else the id QC-Link returned) and saying to create a token for the other company.
- AC-6.5 · Any other 409 keeps its existing conflict message.

### FR-7 · v1.0 · Active
**Priority**: Should · **Source**: BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

A rate-limited read waits as QC-Link says, a bounded number of times, and then reports it.

**Acceptance criteria**
- AC-7.1 · A 429 with `Retry-After: 2` on a GET → the client waits about 2 seconds and sends the request again; a success on the retry is returned as a success.
- AC-7.2 · With no `Retry-After` header the client uses the body's `retryAfter`; with neither it uses 5 seconds.
- AC-7.3 · After 2 retries still answered 429, the client returns an error result of kind `rate_limited` that says how long to wait.
- AC-7.4 · A demanded wait over 30 seconds is not waited: the client returns `rate_limited` at once, stating the wait.
- AC-7.5 · No status other than 429 is ever retried (including 401, 403, 404, 409 and 5xx).
- AC-7.6 · `Retry-After` may be seconds or an HTTP date; both are understood; a malformed value is treated as absent.

### FR-8 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-7.12, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

The server finds QC-Link from either an API address or a QC-Link address, and checks what QC-Link says
about itself without ever sending the token anywhere new.

**Acceptance criteria**
- AC-8.1 · With only `QC_LINK_API_URL` set, behaviour is exactly as before (106 FR-1).
- AC-8.2 · With only `QC_LINK_URL` set, the server reads `/.well-known/qc-link.json` from that origin and uses the discovered API **path** on that origin.
- AC-8.3 · With both set, requests go to `QC_LINK_API_URL`; discovery (from `QC_LINK_URL`) supplies identity and the token-creation link only.
- AC-8.4 · With neither set, startup fails naming **both** variables.
- AC-8.5 · If the discovered API address has a different origin from the configured one, the server warns that QC-Link advertises another address and keeps using the configured origin; when the advertised host is `localhost`, `127.0.0.1` or `::1` and the configured host is not, the warning names `qc-link-backend#610`. Neither case fails startup.
- AC-8.6 · A discovered token-creation link whose host is local while the configured host is not is not shown to the user (the message uses the generic wording "Settings → API tokens in QC-Link" instead).
- AC-8.7 · A discovery request that fails, is absent (404) or is malformed does not fail startup; the report says that QC-Link did not describe itself.
- AC-8.8 · Discovery and every other startup request send **no** `Authorization` header except the introspection call, and none follows a redirect.

### FR-9 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-7 NFR-3, BRD-INTEG-8.15 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

The version handshake keeps working across contract 1.x and 2.x, including 2.5, and the release says which
QC-Link it needs.

**Acceptance criteria**
- AC-9.1 · A QC-Link on contract 1.0, 1.4, 2.0 and 2.5 are each accepted at startup (`SUPPORTED_MAJORS` unchanged); 3.0 is refused as today.
- AC-9.2 · Introspection is attempted only on contract ≥ 2.5; on 1.x and on 2.0–2.4 the report names it as unavailable (AC-2.4).
- AC-9.3 · The startup report names the contract version QC-Link speaks, as today.
- AC-9.4 · The gate-9 evidence for this feature states: **full behaviour requires QC-Link API contract ≥ 2.5; below that the server starts with reduced reporting.**

### FR-10 · v1.0 · Active
**Priority**: Must · **Source**: BRD-INTEG-8.15, BRD-INTEG-7.12 · **Since**: 0.1.0 · **Changed**: 0.1.0 (2026-10-26)

The README tells a user how to get and use the token the way QC-Link now works.

**Acceptance criteria**
- AC-10.1 · The README's configuration section names `QC_LINK_API_URL`, `QC_LINK_URL` and `QC_LINK_TOKEN`, and links to the token-creation page pattern `<QC-Link web address>/settings?tab=pat`.
- AC-10.2 · It explains the token's name, the four expiry choices (7, 30, 90 days, 1 year; default 7), read vs read-write, and that a token belongs to one company.
- AC-10.3 · It has a table of every message this feature adds — shape, startup report, expiry, rejected, expired, read-only, cannot-manage, workspace, rate-limited — with the fix for each.
- AC-10.4 · It says a rotated or replaced token needs a restart, and that the Profile-page instructions no longer apply.
- AC-10.5 · The `.env` example and `CLAUDE.md` configuration paragraph name the new variable and no longer say "Profile page".

## 6. Non-Functional Requirements

### NFR-1: The token is never shown
- **Category**: Security
- **Source**: BRD-INTEG-7 NFR-1, Principle VI, hard rule 7
- **Requirement**: No message this feature adds — startup report, instructions text, error result, warning, thrown error — contains the token or any substring of it of 4 or more characters, at any log level.
- **Verification**: A test that runs every new failure and report path with a token made of a recognisable pattern and asserts the pattern appears in no output (stderr, MCP instructions, tool results); plus a sweep of the live walk's captured output.

### NFR-2: Startup stays bounded and cheap
- **Category**: Reliability
- **Source**: BRD-INTEG-7 NFR-3, 106 FR-12
- **Requirement**: Startup adds at most **two** requests to today's one (discovery, introspection); each startup request times out after **10 seconds**; total added startup time against a reachable QC-Link at p95 is under **1 second** (measured over 20 starts on a local QC-Link).
- **Verification**: Unit tests with a fake server that never answers (timeout fires, startup outcome stated); a count of requests in the integration test; the timing run recorded in the evidence.

### NFR-3: Nothing existing breaks
- **Category**: Reliability
- **Source**: BRD-INTEG-7 NFR-3, `124-backend` NFR-3
- **Requirement**: An existing configuration (`QC_LINK_API_URL` + a legacy 69-character `QC_LINK_TOKEN`) against a QC-Link on contract 1.x, 2.0–2.4 or 2.5 starts and serves all 14 tools exactly as before; every 106 tool test and 106 integration test that passed still passes, apart from 106 FC-MCP-9, which this feature supersedes (FR-1).
- **Verification**: The full 106 unit and integration suites re-run unchanged; a fixture per contract version.

## 7. Success Criteria

- **SC-1**: A QA creates a 30-day read-write token in QC-Link, pastes it into their MCP config, and the first thing the server says is their name, company, "read-write" and the end date — with no other setup.
- **SC-2**: A QA pastes half a token and is told it looks cut short, within a second, without the server contacting QC-Link and without the token appearing in any output.
- **SC-3**: Revoking the token in QC-Link makes the server's very next call say "rejected" (not "expired"); a token the server knew ended yesterday says "expired" with that date.
- **SC-4**: An existing 106-era setup keeps working untouched.

## 8. API Surface

Consumed, not provided — `qc-link-mcp` has no HTTP surface. Contract owner: `124-backend`; verified against
`src/controllers/personalAccessToken.controller.ts` and `src/controllers/wellKnown.controller.ts` on
backend `main` (2026-10-26).

| Method | Path | Auth | Used for | Requirement |
|---|---|---|---|---|
| GET | `/.well-known/qc-link.json` | none | discovery: `name`, `id`, `webUrl`, `apiUrl`, `apiVersion`, `authMethods`, `tokenPrefix`, `tokenCreationUrl` | FR-8 |
| GET | `/api/version` | none | contract handshake (106 FR-12) | FR-9 |
| GET | `<api root>/users/me/tokens/current` | token | introspection: `{ success, data: { tokenId, name, permission, companyId, companyName, expiresAt, createdAt?, isLegacy, status, owner{ id, email, firstName, lastName, role } } }` | FR-2, FR-3 |

Error cases handled: **401** `{success:false, message:'Invalid or expired token'}` (one body for expired, revoked, unknown and deactivated-owner — FR-5); **403** `code: TOKEN_READ_ONLY` / `TOKEN_CANNOT_MANAGE_TOKENS` (FR-6); **409** `code: WORKSPACE_MISMATCH`, `activeCompanyId` (FR-6); **429** body `retryAfter`, header `Retry-After` (FR-7); **400** `TOKEN_REQUIRED` cannot occur (this server never uses a session).

Two shapes differ from the brief and are what the spec follows: the introspection payload is **flat**
(`companyId` / `companyName`, not a nested `company`; `tokenId`, not `id`), and `data.status` is one of
`active | expiring_soon | expired | revoked`. `contracts/` holds no contract: the backend publishes none for
this call yet (`124-backend` spec §8 says "detailed contracts go in `contracts/`", which is empty on
`main`), so this table is the consumer's record of what it relies on.

## 9. QC-Link API surface consumed

Every tool keeps calling the endpoints 106 documented; this feature adds only the three above. What each
does when QC-Link refuses is in FR-5 to FR-7. Nothing here touches a database (Principle VI).

## 10. Security & Tenancy

- **Authorization**: unchanged and inherited. The server acts as exactly the token's owner, in exactly the
  token's company. The permission guard (FR-4) is advisory: QC-Link's `403 TOKEN_READ_ONLY` is the
  authority, and an unknown permission never blocks (TD-5).
- **The token never goes to a new place** (`BRD-INTEG-7.13`, TD-2): requests go to the configured origin;
  discovery cannot redirect them; redirects are not followed (`redirect: 'manual'` already in the client,
  extended to the startup requests).
- **Secrecy** (NFR-1): the token is never echoed, not even to say what is wrong with it.
- **Roles**: any role holds a token. A token cannot manage tokens (`124-backend` TD-4) — the server says so
  (FR-6).
- **Refusals are never masked**: every 401/403/409/429 becomes an error result (hard rule 5); only a 429 is
  waited on, never a refusal of access (hard rule 6).
- **No CSRF / no audit here**: reads only; QC-Link audits by token id (`124-backend` FR-7).

## 11. Traceability Matrix

| Requirement | Task(s) | Test file(s) | Gate coverage |
|---|---|---|---|
| FR-1 | T1.1 | `src/client/token.test.ts`, `src/config.test.ts` | unit, bdd, live |
| FR-2 | T3.1 | `src/client/introspection.test.ts`, `src/server.test.ts`, `tests/integration/tokenHandling.test.ts` | unit, integration, bdd, live |
| FR-3 | T3.2 | `src/client/introspection.test.ts`, `src/server.test.ts` | unit, bdd, live |
| FR-4 | T2.3 | `src/client/writeGuard.test.ts` | unit, bdd |
| FR-5 | T2.1 | `src/client/errors.test.ts`, `src/client/QcLinkClient.test.ts` | unit, integration, bdd, live |
| FR-6 | T2.1 | `src/client/errors.test.ts`, `src/client/QcLinkClient.test.ts` | unit, integration, live |
| FR-7 | T2.2 | `src/client/QcLinkClient.test.ts` | unit, integration |
| FR-8 | T1.2, T1.3 | `src/client/discovery.test.ts`, `src/config.test.ts` | unit, integration, live |
| FR-9 | T3.1, T4.3 | `src/client/version.test.ts`, `tests/integration/versionHandshake.test.ts` | unit, integration, deploy |
| FR-10 | T4.1 | `README.md`, `src/readme.test.ts` | unit, bdd |
| NFR-1 | T1.1, T2.1, T3.1 | `src/client/secrecy.test.ts` | unit, live |
| NFR-2 | T3.1 | `src/client/introspection.test.ts`, `tests/integration/tokenHandling.test.ts` | unit, integration |
| NFR-3 | T3.V, T4.2 | the 106 suites unchanged, `tests/integration/versionHandshake.test.ts` | unit, integration, live |

## 12. Assumptions & Dependencies

- **Depends on**: `124-backend` (`qc-link-backend#601`) merged and live — API contract **2.5**,
  `GET /users/me/tokens/current`, `GET /.well-known/qc-link.json`. Verified in code 2026-10-26.
- **Depends on**: `124-frontend` (`qc-link-frontend#314`) for the page the README links to; the README link
  is by pattern, so it does not block.
- **Assumption**: the introspection payload stays flat as in §8; if it is nested later, the contract
  version would move and FR-2 would be re-specced.
- **Assumption (TD-4)**: the checksum is the first six hex characters of the SHA-256 of everything before
  them (`src/utils/personalAccessToken.ts`, backend). A backend change would break FR-1 AC-1.1/1.3.
- **Known gap, not ours**: `qc-link-backend#610` — `/.well-known/qc-link.json` advertises `localhost` on
  dev and prod until `PUBLIC_API_URL` / `FRONTEND_URL` / `INSTANCE_*` are set. TD-2 makes this harmless;
  FR-8 AC-8.5/8.6 make it visible.
- **Assumption**: 429 responses carry `Retry-After` (express-rate-limit with `standardHeaders`); the body's
  `retryAfter` is the fallback because it was not confirmed against a live response (verify at gate 8).
- **Supersedes**: 106 `FC-MCP-9` ("a malformed token starts the server and fails on the first call").
  A *shape* check is local and cannot be confused with an unreachable QC-Link, which was that case's
  concern; the server still does not verify the token against QC-Link before the version handshake.
- **Not changed**: `qc-link-mcp#4` (106, built) and `qc-link-mcp#15` (release tracker, open).

## 13. Change Log

| Spec | Date | Req | Change | Why |
|---|---|---|---|---|
| 0.1.0 | 2026-10-26 | — | initial draft, status Review | `BRD-INTEG-7` P3 / `BRD-INTEG-8.15` — owner asked for the MCP half of feature 124 once the backend (`#601`) merged; decisions TD-1, TD-2, TD-4, TD-6, TD-7, TD-9 awaiting confirmation |
| 0.2.0 | 2026-10-26 | FR-3 | warning threshold 7 days → `min(7 days, 25 % of lifetime)` when `createdAt` is known (AC-3.1, AC-3.3, new AC-3.5); introspection shape gains optional `createdAt`; status Approved | owner approval 2026-10-26 ("approved MCP 124, i agree with your recommendation") confirming every flagged TD, and instructing the TD-6 refinement; the owner's approval of the changed behavior is recorded here, so implementation may start |
