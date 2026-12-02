# Manual BDD Test Scenarios: Automation case id shapes (mcp)

**Feature**: `137-automation-case-id-shapes` · **Spec**: [spec.md](./spec.md)

## Preconditions

- Environment: local; a project with `in-playwright-mock` registered; a Tester account.

---

## FR-1 — accept the real shapes

### Scenario 1.1: a mock id with two digits
```gherkin
Given I am signed in as a Tester with a registered in-playwright-mock
When I link a test case to MC-AT-07
Then the link is created
```
**Result**: ☑ Pass — walked live 2026-11-12 through a stdio SDK client on 2.27: link_automation MC-AT-07 → linked; TC-po-exp-0012 → refused locally naming the rule, nothing written (vishal.tyagi session, 2026-11-12)

### Scenario 1.2: a typo
```gherkin
Given the same setup
When I link a test case to TC-po-exp-0012
Then it is refused and the accepted format is named; nothing is stored
```
**Result**: ☑ Pass — walked live 2026-11-12 through a stdio SDK client on 2.27: link_automation MC-AT-07 → linked; TC-po-exp-0012 → refused locally naming the rule, nothing written (vishal.tyagi session, 2026-11-12)
