# Manual BDD Test Scenarios: <Feature Title>

**Feature**: `<NNN>-<slug>` · **Spec**: [spec.md](./spec.md)

Covers what automation cannot: cross-role journeys, email content, visual states, permission
boundaries a unit test stubs away. Every scenario names the requirement it proves.

## Preconditions

- Environment: local (`docker compose up -d postgres redis` + `npm run dev`)
- Seed data: <which company, users, roles>
- Accounts: <role → login used>

---

## FR-1 — <requirement title>

### Scenario 1.1: <happy path>
```gherkin
Given I am signed in as a <role> in company "<Acme>"
  And <precondition>
When I <action>
Then <observable outcome>
  And <side effect: notification, audit row, email>
```
**Result**: ☐ Pass ☐ Fail — *tester, date, notes*

### Scenario 1.2: <permission denied>
```gherkin
Given I am signed in as a Viewer
When I attempt to <action>
Then the control is not offered in the UI
  And a direct API call returns 403
```
**Result**: ☐ Pass ☐ Fail

### Scenario 1.3: <cross-tenant rejection>
```gherkin
Given I am signed in as a Super Admin in company "Acme"
When I request a resource belonging to company "Globex" by its id
Then the response is 404 (not 403 — existence is not disclosed)
```
**Result**: ☐ Pass ☐ Fail

---

## Coverage

| Requirement | Scenarios |
|---|---|
| FR-1 | 1.1, 1.2, 1.3 |
