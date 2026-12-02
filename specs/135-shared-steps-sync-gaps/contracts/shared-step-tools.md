# Contract: the shared step tools

**Feature**: `135-shared-steps-sync-gaps` · Phase A (FR-1..FR-4; no QC-Link version gate) · Tool names, argument names and descriptions below are **reviewed contract text** (Constitution Principle VII, hard rule 9): changing one changes which tool a model picks.

QC-Link routes consumed (checked 2026-11-05 in `qc-link-backend`; present on every contract this client supports, see plan): `GET|POST /projects/{projectId}/shared-steps`, `GET|PUT|DELETE /projects/{projectId}/shared-steps/{id}`, `GET /projects/{projectId}/shared-steps/{id}/usage`.

Shapes QC-Link returns (`data` envelope omitted):

| Call | Success | Notes |
|---|---|---|
| list | array of `{id, name, description, stepCount, usageCount, createdAt, updatedAt}` ordered by name | not paged, no total |
| one | the summary plus `steps: [{id, ordinal, action, testData, expectedResult}]` | 404 `NOT_FOUND` when absent, deleted or in another project |
| usage | `{count, testCases: [{id, key, title, status}]}`, `page`, `limit` (max 100) | `count` = all live cases using the group |
| create | 201, one group as above | 400 `VALIDATION_ERROR` (name, steps, `steps[i].action`); a duplicate name is an **unhandled 500** |
| replace | 200, one group | same validation; whole step list replaced |
| delete | `{success, message}`; 409 `SHARED_STEP_IN_USE` | soft delete; name reusable |

## `get_shared_steps` (read, 16th default tool)

**Description (contract text)**: `Find a project's shared step groups — the reusable blocks of steps that many test cases point at (for example "Log in as Property Owner"). With no id or name it lists every group with its step count and how many cases use it (up to 200, and it says when there are more). With id or name it returns that group's steps in order. Add usage: true to list the cases that use the group, a page at a time. Use this before create_test_case or update_test_case to find the exact name of a group to reference, and before update_shared_step to see what an edit would change. Read-only.`

| Argument | Type | Rule |
|---|---|---|
| `projectId` | string, min 1 | required |
| `id` | string | optional; a group id. Give `id` or `name`, not both |
| `name` | string, trim, 1–255 | optional; the **exact** group name (case-sensitive, as QC-Link's uniqueness is) |
| `usage` | boolean | optional, default false; needs `id` or `name` |
| `page` | integer 1–1000 | optional, default 1; with `usage: true` only (page size 100) |

**Results**
- List: `{projectId, groups: [{id, name, description, stepCount, usageCount}], total, shown, truncated, note?}`. `truncated: true` and `note: "N groups in all; the first 200 are shown. Ask for one by name."` when `total > 200`.
- One: `{group: {id, name, description, stepCount, usageCount, steps: [{position, action, testData, expectedResult}]}}`.
- Usage: `{group: {id, name}, usageCount, page, pageSize, cases: [{key, title, status}], hasMore}`; `usageCount` is QC-Link's `count`, so a partial page is never presented as complete.

**Refusals / errors** (all as received, never retried; none is an empty result)
- `invalid_arguments` before any request: `id` and `name` both given; `usage` without `id`/`name`; `page` without `usage`; `id` not a UUID.
- `not_found`: a name or id matching no live group, with `nearest: [up to 5 names]` (case-insensitive substring, then edit distance <= 3) and the line `No live shared step group named "X" in this project.` A project of another company answers QC-Link's 404 as `not_found`, never a permission error.
- 401/403/429 and unavailable: the usual refusal text.

Available to a read-only token (AC-1.5): it is in `TOOL_REGISTRY` and uses only `get`.

## `create_shared_step` (write)

**Description (contract text)**: `CHANGES QC-LINK: create a shared step group in a project — a named, reusable block of steps (name, optional description, at least one step with an action) that test cases can then reference by name in create_test_case, update_test_case or sync_test_cases instead of copying the steps. Names are unique per project: if the name is taken the call changes nothing and tells you which group holds it. Sending the same group twice creates one. Needs the Tester role in the project; a Viewer is refused by QC-Link. Nothing here deletes.`

| Argument | Type | Rule |
|---|---|---|
| `projectId` | string, min 1 | required |
| `name` | string, trim, 1–255 | required |
| `description` | string, max 10000 | optional |
| `steps` | array 1–200 of `{action: trim 1–2000, testData?: max 2000, expectedResult?: max 2000}` | required; strict objects |

**Flow**: validate → read the group list (one GET) → if a live group has this exact trimmed name: identical description and steps → `{created: false, alreadyExists: true, identical: true, group}`; otherwise `{created: false, alreadyExists: true, group: {id, name, stepCount, usageCount}, next: "A group named X already exists (id …). Use update_shared_step to change it."}` and no write → else POST once.
**Success**: `{created: true, group: {id, name, description, stepCount, steps}}`. **Refusals**: `invalid_arguments` (empty `steps`, step with no action, name over 255, unknown key) before any request; 403 as received; a 500 from a name that was taken between the check and the write is shown as received, with "read the group list before repeating".

## `update_shared_step` (write)

**Description (contract text)**: `CHANGES QC-LINK: change a shared step group's name, description and steps, found by id or exact name. The steps you send REPLACE the group's whole step list. Every test case that uses the group changes with it, so if any case uses the group nothing is written until you repeat the call with confirmUsage set to the number of cases using it; the refusal lists the first ten. Sending what the group already holds changes nothing. Needs the Tester role. Nothing here deletes.`

| Argument | Type | Rule |
|---|---|---|
| `projectId` | string | required |
| `id` / `name` | string | give exactly one (`name` = the group's **current** exact name) |
| `newName` | string, trim, 1–255 | optional; default keeps the name |
| `description` | string, max 10000 (empty string clears it) | optional; default keeps it |
| `steps` | as in create | optional: when sent it REPLACES the whole list; when omitted the group's own steps are read and sent back (a rename or a new description). At least one of `newName`, `description`, `steps` is required |
| `confirmUsage` | integer >= 0 | required when `usageCount >= 1`, and must equal it |

**Flow**: resolve group (list + one) → compare name/description/steps with what was read: identical → `{updated: false, unchanged: true}` and no write → if `newName` is another live group's name → `alreadyExists` naming it, no write → read usage `count` n; `n >= 1` and `confirmUsage !== n` → `{updated: false, needsConfirmation: true, usageCount: n, cases: [first 10 {key, title}], next: "N cases use this group. Repeat with confirmUsage: N to apply."}` → PUT once.
**Success**: `{updated: true, group, stepsBefore, stepsAfter, replacedWholeList: true, casesAffected: n}`. **Refusals**: `not_found` (deleted or unknown, with nearest names); `invalid_arguments`; 403/429 as received.

## `delete_shared_step` (write) — the one deletion this server has (owner D-2, 2026-11-05)

**Description (contract text)**: `CHANGES QC-LINK: delete ONE shared step group, found by id, only when no test case uses it. confirmName must equal the group's exact name, character for character; without it nothing is deleted and you are told the name and how many cases use the group. QC-Link refuses to delete a group that any case still uses; list those with get_shared_steps usage. One group per call; there is no bulk form. Needs the Project Admin role; a Tester is refused by QC-Link. The group's name can be reused afterwards. This is the only tool here that deletes anything.`

| Argument | Type | Rule |
|---|---|---|
| `projectId` | string | required |
| `id` | string (UUID) | required; a single id — an array or a comma list fails the schema (AC-4.4) |
| `confirmName` | string, 1–255 | required; exact, not trimmed or case-folded |

**Flow**: GET group (name, `usageCount`) → `confirmName !== name` → `{deleted: false, name, usageCount, next: "Repeat with confirmName set to the exact name to delete."}` and no DELETE → DELETE once. Client rule: `QcLinkWriteClient.delete` accepts only `/projects/{id}/shared-steps/{uuid}`.
**Success**: `{deleted: true, name, nameReusable: true}`. **409 `SHARED_STEP_IN_USE`**: refusal text carries QC-Link's message and `N cases use it; read them with get_shared_steps (id, usage: true)`. **403** (Tester): QC-Link's refusal as received, not retried.
