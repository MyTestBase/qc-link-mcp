# BDD Scenarios: MCP Personal Access Token Handling

**Feature**: `124-pat-token-handling` · **Spec**: [spec.md](./spec.md) · **Issue**: innago-property-management/qc-link-mcp#21
**Functional cases**: [`../functional/token-handling/functional-cases.md`](../functional/token-handling/functional-cases.md) — FC-TOK-58, 60, 61, 62, 63

Gate 5, and gate 8's evidence. Each journey is to be walked **through a real MCP client**
(`@modelcontextprotocol/sdk`'s `Client` over `StdioClientTransport`, or Claude Code) against a **real
QC-Link on API contract 2.5**. A unit test calling a function directly is not gate 8.

**Walked 2026-10-26** against a **local QC-Link** (a fresh clone of `qc-link-backend` `main`, API contract
**2.6**, on `:3472`, in a throwaway database that was dropped afterwards), with the **built** server
(`node dist/index.js`) driven by `@modelcontextprotocol/sdk`'s `Client` over `StdioClientTransport`. Real
tokens were created through the backend's own session API (a throwaway user in the "Taazaa" company) and
read from a file by the walk script; no token was ever printed, and the script asserted that no 8-character
run of any token appeared in any output ("LEAK" never fired). Each `Walked:` block records what happened.

Tokens are created the way a user creates them: at `<web>/settings?tab=pat` (frontend `#314`), or through
the backend's own session-authenticated API on a local QC-Link. **Never paste a token into this file or
an issue** — record only its name and permission.

---

## Scenario 1 — A QA connects with a freshly created token and learns what it can do (FC-TOK-58)

```gherkin
Feature: The server knows whose token it holds

  Scenario: A read-write token, 30 days
    Given a QA has created a token named "MCP — laptop" with read-write permission and a 30-day expiry
    And an MCP client configured with QC_LINK_URL (or QC_LINK_API_URL) and QC_LINK_TOKEN
    When the client starts the server
    Then the startup report names the instance, the QA, their role, their company,
         "read-write" and the end date
    And it contains no warning, and does not contain the token or the QA's email address

    When the QA asks "which QC-Link am I connected to and what can you do?"
    Then the assistant answers from the server's instructions: instance, name, company,
         read-write, and when the token ends

  Scenario: A token with 3 days left
    Given the token ends in 3 days
    When the client starts the server
    Then the startup report carries a warning naming the end date and the token settings page
    And no tool result ever has that warning appended

  Scenario: A malformed token is refused without echoing it
    Given QC_LINK_TOKEN is the real token with its last 8 characters removed
    When the client starts the server
    Then the process exits non-zero before any request reaches QC-Link
    And stderr says the token looks cut short or mistyped, and points to the settings page
    And stderr does not contain any part of the token
```

**Walked:** 2026-10-26, MCP SDK `Client` over stdio, `QC_LINK_URL=http://localhost:3472` only (no API address).
- Read-write token "gate8 rw 30d": stderr — `connected to QC-Link (http://localhost:3472/api/v1) as Gate Eight (developer), in company Taazaa, using token "gate8 rw 30d" with read-write permission, ending 2026-11-25 (UTC).` then `ready — 14 tools available`; no warning; no email; no token. The MCP `instructions` carried the same sentence (what an assistant answers "which QC-Link am I connected to?" from). `list_projects` succeeded (`isError` false). With **both** variables set the same report printed and requests went to the API address.
- Token with ~30 h left, created 6 days earlier (a 7-day token): the report and the instructions both carried `warning: This token ends 2026-10-27 (UTC) (in 29 hours). Create a new token at <page>…`; the warning was **not** appended to the `list_projects` result. A **fresh** 7-day token printed **no** warning (TD-6: threshold 42 h once `createdAt` is known — the live introspection does return `createdAt`).
- Cut-short token (last 8 characters removed): the process exited non-zero in 263 ms with `QC_LINK_TOKEN has 67 characters; a QC-Link token has 75 (or 69 for a Legacy token). It looks cut short or has extra characters. Create a new token at Settings → API tokens in QC-Link (<QC-Link web address>/settings?tab=pat) and copy it whole.` — no part of the token. (A malformed token is refused before any request; that no request is made is asserted in `startup.test.ts` and `tokenHandling.test.ts`, not from the live backend's log.)

---

## Scenario 2 — Revoked is "rejected", expired is "expired" only when known (FC-TOK-60, FC-TOK-61)

```gherkin
Feature: The server never invents a diagnosis

  Scenario: The token is revoked while the server is running
    Given the server started with a valid token and learned its end date, which is in the future
    When the QA revokes the token in QC-Link
    And the assistant calls list_projects
    Then the tool returns an error result (isError true) saying QC-Link rejected the token
    And it says QC-Link does not say why
    And it does not say "expired" or "revoked"
    And exactly one request was made for that call

  Scenario: The token ends while the server is running
    Given the server started with a token ending in five minutes (local QC-Link, end date set in the database)
    When that moment passes
    And the assistant calls list_projects
    Then the error result says the token expired on the learned date
    And points to the token settings page

  Scenario: The server starts with a token that already ended
    Given a token whose end date has passed
    When the client starts the server
    Then the server does not start
    And the message says QC-Link rejected the token and does not say why
```

**Walked:** 2026-10-26, same harness; the database edits were made on the throwaway local database only.
- Revoked while running: `list_projects` succeeded; after the token was revoked the next call returned `isError: true`, reason `unauthenticated`, `QC-Link rejected the configured token and does not say why — it answers the same way whether the token ended, was withdrawn, never existed or its owner was deactivated. Check the token at <page>…`. It did **not** say "expired" or "revoked" as fact.
- Ends while running: the server started with a token ending in 9 seconds (the report carried the ≤-threshold warning), waited past the end, and the next `list_projects` returned `isError: true` with `The configured QC-Link token expired on 2026-10-26 (UTC) (the end date QC-Link reported for it). Create a new token at <page>, update QC_LINK_TOKEN and restart qc-link-mcp.`
- Starting with an already-ended token, and with a revoked token: both refused to start (TD-7), stderr `cannot start: QC-Link rejected the configured token and does not say why …`; no token in the output.

---

## Scenario 3 — A read token, and a role that may not (FC-TOK-62, FC-TOK-63 — the mandatory negative path)

```gherkin
Feature: Permission is reported honestly and refusals are never empty

  Scenario: A read token reads and says it is read-only
    Given a token with read permission
    When the client starts the server
    Then the startup report says "read"
    And list_projects returns the QA's projects

  Scenario: The write guard refuses before sending
    Given the learned permission is read
    When code calls the write guard
    Then it returns a refusal naming the permission "read" and how to create a read-write token
    And no request is made
    # Unit-level until the first write tool exists (BRD-INTEG-2.2 W0); recorded as such, not as walked.

  Scenario: A role that may not see a project is refused, not shown nothing
    Given a token whose owner is not a member of a project in the same company
    When the assistant asks for that project's test cases
    Then the tool returns an error result (isError true) that says the account may not access it
    And it is not described as a token problem
    And it is not an empty list
```

**Walked:** 2026-10-26, same harness.
- Read token "gate8 read 7d": the report said `with read-only permission`; the instructions said `This token is read-only: QC-Link will refuse any attempt to change data with it.`; `list_projects` succeeded.
- **Negative path (mandatory, CLAUDE.md gate 8):** with that read token, `qc_link_read` on `/companies` (super-admin only) returned `isError: true`, reason `refused`: `QC-Link refused this request: the account this token belongs to does not have access to it. This is a permission result, not an empty one — do not report it as "nothing found".` Not described as a token problem, not an empty list.
- The write guard half is unit-level by design (`src/client/tokenFailures.test.ts`, FC-TOK-23…27): no write tool exists to call it (`BRD-INTEG-2.2` W0). Recorded as unit evidence, **not** as walked.
- Not walked: "a token whose owner is not a member of a project in the same company" — the throwaway user belongs to one company with no projects; the plain-403 shape is the `/companies` refusal above and the integration test `tokenHandling.test.ts` (plain 403).
- Live **429** obtained: 100 parallel reads tripped the per-token limiter (`Retry-After: 30` header, body `retryAfter: 60`); a `list_projects` call through the MCP client then waited 13 s (the server honoured the header and retried) and returned the data (`isError` false). The header is present on a real 429, as the spec assumed (spec §12).

---

## Scenario 4 — An older QC-Link still works (FC-TOK-50)

```gherkin
Feature: Reduced reporting, never a refusal to start

  Scenario: QC-Link below contract 2.5
    Given QC-Link reports API contract 1.4 (or 2.0 to 2.4)
    And QC_LINK_API_URL and a legacy 69-character token, exactly as a 106-era user configured them
    When the client starts the server
    Then it starts with all 14 tools
    And no introspection request is made
    And the report says permission and expiry are unknown because this QC-Link needs contract 2.5
```

**Walked:** 2026-10-26 through a real MCP client over stdio against one-route fake QC-Links at contracts 1.0, 1.4, 2.0, 2.4 and 2.5 (`tests/integration/tokenHandling.test.ts` and `versionHandshake.test.ts`, all green): starts with all tools; below 2.5 no introspection request is made and the report says permission and expiry are unknown and that contract 2.5 is needed. (The live local QC-Link is on 2.6, so a below-2.5 QC-Link cannot be walked live.)
