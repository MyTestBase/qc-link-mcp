# qc-link-mcp

**Read QC-Link from inside your AI assistant.**

QC-Link holds requirements, test cases, test cycles and defects. This is an
[MCP](https://modelcontextprotocol.io) server that lets an assistant — Claude Code, Claude Desktop,
or any MCP client — read them, so you can ask *"which test cases cover refunds, and which of them
failed in the last cycle?"* without leaving your editor.

With a **read** token it only reads: nothing it does can change anything in QC-Link. With a **read-write**
token it can also **create test cycles, publish manual test results, and add or update test cases** — the
workflow for QAs working from `example-functional-cases` (see [Writing to QC-Link](#writing-to-qc-link)).

---

## Setting it up

About ten minutes, and you need nothing from an administrator. Create the token first, then install.

### 1. Create a personal access token

In QC-Link, open **Settings → API tokens** — that is `<QC-Link web address>/settings?tab=pat` — and
create a token:

- **Name** it after where it will live ("MCP — laptop"), so you can tell your tokens apart and revoke
  the right one.
- **Expiry** is one of **7 days, 30 days, 90 days or 1 year**. The default is **7 days**; pick longer
  for a token you do not want to renew every week.
- **Permission** is **read** or **read-write**. A *read* token is enough to ask questions and can never
  change anything, whatever else happens. To create cycles, publish results or add and update test cases
  you need a *read-write* token; with a read token the write tools are not offered at all.
- A token belongs to **one company**. To work in another company, create a token there.

Copy the value; it starts with `qclp_`.

The token is **you**: it carries exactly your own access, no more. Anything you cannot see in
QC-Link, the assistant cannot see either.

> **Copy it immediately.** It is shown once and cannot be retrieved afterwards. If you lose it, create
> a new one. The Profile-page instructions from earlier versions of this README no longer apply.

### 2. Install

The server is a Node program. You need **Node 20 or newer**.

**From npm (recommended)** — nothing to install; your assistant runs it with `npx` (step 3):

```bash
npx -y qc-link-mcp      # smoke test: prints a configuration error until QC_LINK_URL and QC_LINK_TOKEN are set
```

**From a clone** (for development, or to run unreleased changes):

```bash
git clone git@github.com:MyTestBase/qc-link-mcp.git
cd qc-link-mcp
npm run setup
```

`npm run setup` installs, builds, puts a `qc-link-mcp` command on your PATH and prints the exact line
to register it with your assistant. It is safe to run again. Update a clone with `npm run update`, then
restart your assistant. If QC-Link has moved to a contract this copy cannot read, the server refuses to
start and says so — update, do not work around it.

**Any QC-Link instance.** The server has no built-in address: it works with whichever QC-Link you point
`QC_LINK_URL` at (a hosted, self-hosted or local one). One token belongs to one instance, so to
use several, register the server once per instance under different names.

### 3. Tell your assistant about it

Environment variables:

| Variable | What it is |
|---|---|
| `QC_LINK_TOKEN` | The token from step 1. Required. |
| `QC_LINK_URL` | QC-Link's **API host** (the origin only, e.g. `https://api.your-qc-link.example.com`). The server asks `/.well-known/qc-link.json` there for the API path and for the link to the token page. |
| `QC_LINK_API_URL` | QC-Link's API root, e.g. `https://your-qc-link/api/v1`. The alternative to `QC_LINK_URL`; it wins for requests when both are set. |
| `QC_LINK_SOURCE_REPO` | Optional. The source repository the **source IDs** of cases this server writes belong to (QC-Link API contract 2.24+). Default `example-functional-cases` (the name QC-Link's own backfill gave existing cases — set it to your own repository's name on another instance); blank means the default. Not a secret. |

**Set either address, or both.** `QC_LINK_URL` is usually enough. Whatever QC-Link says about
itself, **requests only ever go to the address you configured** — a different address in QC-Link's
self-description is a warning, never a destination.

**Claude Code** — from anywhere (this is the line `npm run setup` prints):

```bash
claude mcp add qc-link \
  --env QC_LINK_URL=https://api.your-qc-link.example.com \
  --env QC_LINK_TOKEN=qclp_your_token_here \
  -- npx -y qc-link-mcp
```

(Installed from a clone? Use `-- qc-link-mcp` instead of `-- npx -y qc-link-mcp`.) For a second instance, repeat
with another name, e.g. `claude mcp add qc-link-staging …`.

**Claude Desktop** — add this to your `claude_desktop_config.json`. A desktop app does not see your
shell's PATH, so use the absolute path `npm run setup` printed:

```json
{
  "mcpServers": {
    "qc-link": {
      "command": "npx",
      "args": ["-y", "qc-link-mcp"],
      "env": {
        "QC_LINK_URL": "https://api.your-qc-link.example.com",
        "QC_LINK_TOKEN": "qclp_your_token_here"
      }
    }
  }
}
```

Installed from a clone, a desktop app does not see your shell's PATH: use `"command": "node"` with
`"args": ["/absolute/path/to/qc-link-mcp/dist/index.js"]`. A local QC-Link can use
`QC_LINK_API_URL=http://localhost:3000/api/v1` instead.

### 4. Check it works

Restart your assistant. At startup the server tells you whose token it is, what it can do and when it
ends — for example *connected to QC-Link as Quinn Ayres (qa_engineer), in company Acme Ltd, using token
"MCP — laptop" with read-write permission, ending 2026-11-25 (UTC)* — and your assistant is told the
same, so you can ask it *"which QC-Link am I connected to, and what can you do?"*. Then ask:

> *Which QC-Link projects can I see?*

You should get your projects back. If you do, you are done.

**A rotated or replaced token needs a restart.** What the server learns about the token at startup is
what it uses until it is restarted.

---

## What the assistant is allowed to do

**The short version:** the assistant acts as **you**, through your token, and never gets more than your own
access in the QC-Link web app. What it can touch is decided by three things together: the token's permission,
your role on the project, and a short list of things this server will not do at all.

### 1. The token's permission

| | Read token | Read-write token |
|---|---|---|
| Tools the assistant is offered | the **22 read tools** | the 22 read tools **plus 19 write tools** (41 in all) |
| Can it change QC-Link? | **No.** No write tool is even offered, and QC-Link would refuse one anyway | **Yes**, within your project role (next table) |
| Typical use | looking things up: what exists, what covers what, how a cycle went | pushing cases from `example-functional-cases`, running cycles, recording results, managing shared steps |

### 2. Your role on the project still decides

The role is checked by QC-Link on every request, exactly as in the browser. A refusal is shown to you, never
turned into an empty answer.

| Your project role | What the assistant can do for you |
|---|---|
| **Viewer** | everything the read tools do except `list_cycle_report_shares` (Tester). Write tools, even with a read-write token, come back as QC-Link's refusal (403) |
| **Tester** | all of the above, plus every write tool **except** the two below: cycles (create, change status, duplicate, add/drop cases), results, cases (create, update, move, sync), requirement and issue links, automation links (link, unlink, verify), shared step groups (create, update) |
| **Project Admin** | everything a Tester can, plus `define_custom_field` and `delete_shared_step` |

A project in **another company** is "not found" for everyone, whatever the token.

### 3. What it can do, by area

| Area | Look at | Create or change | Delete |
|---|---|---|---|
| **Projects and folders** | projects, the folder tree | a case's folder path is created when missing; existing folders are **never renamed, moved or removed** | no |
| **Test cases** | list and search (by text, source ID, label, custom field, last-saved time), one case in full: steps, version, custom values, where it came from, covered requirements, linked issues, shared-step marks | create, update, move, retire (status `deprecated`), push up to 200 per call with `sync_test_cases` (shared step references, provenance and a version guard on QC-Link 2.25+) | **no, never** (retiring a case keeps its history) |
| **Shared step groups** | list, read one with its steps, see which cases use it | create, change (you confirm the number of cases it changes), use in cases | **one group at a time**, by typing its exact name, and only while no case uses it (Project Admin) |
| **Automation links** | a case's or a project's links to automated tests, each one's verification state (valid, stale, unverified), the project's automation coverage and gaps | link a case to its automated test, ask QC-Link to verify the links; a case write can carry links too | **one link at a time** (never the case) |
| **Custom fields** | list a project's fields | add a field (Project Admin); an existing field is never edited | no |
| **Requirements** | list, read one with its covering cases, find the uncovered ones | link or unlink cases to requirements. It cannot create, edit or delete a requirement | no |
| **Issues (defects)** | list, read one with what it touches | link or unlink cases. It cannot create, edit or close an issue | no |
| **Test cycles and results** | list, read with QC-Link's own counts | create a cycle, change its status, duplicate it, add or drop cases in an **open** cycle, record `pass`, `fail` or `skipped` | no (a cycle is **closed**, not deleted) |
| **Anything else** | `qc_link_read` reaches result runs, version history, the traceability matrix, milestones and automation status | nothing: it cannot change anything | no |

### 4. What it will never do

- **Delete anything except one unused shared step group or one automation link.** No case, folder, cycle, result, requirement,
  issue, link target or custom field is ever deleted through this server.
- **Change a closed cycle**, or any result in one.
- Do the things that are not built yet: create or edit **requirements, issues or defects**, work with **test
  plans**, **trigger automation** or attach **evidence**, and anything about **users, members, roles, tokens,
  integrations or settings**.
- See another company's data, or anything your role cannot see.
- Reach anything but your QC-Link (`qc_link_read` cannot leave the API root and cannot write), or read its
  database. The server never holds a database credential.
- **Retry a write by itself**, use a second credential, or hide a refusal.

### 5. The brakes built into the writing tools

| Situation | What the server does |
|---|---|
| A new cycle from a **folder**, or from more than **50** cases | previews first; nothing is created until the call is repeated with the count it showed |
| Dropping **more than one** case from a cycle | previews first, the same way |
| A sync that would write **more than 50** cases | previews first; repeat with `confirmWrites` set to that number |
| Changing a **shared step group** that cases use | writes nothing until `confirmUsage` equals the number of cases using it |
| Deleting a **shared step group** | one group per call, and `confirmName` must be its exact name |
| A sync names the version a case had (`expectedVersionNumber`, QC-Link 2.25+) | a case someone saved since is **not written** and is reported `version_conflict` with the stored version and who saved it; the rest are written. Sent without a version, a case is overwritten as before |
| Results | at most **2,000 per call**, sent in requests of 200 (a sync is 200 per call on QC-Link 2.24+, 100 below) |
| A connection drops during a write | you are told the outcome is **unknown**, and the write is not repeated |

Some tools need a newer QC-Link than others; where one does, the assistant is told which version and says so
instead of guessing.

### 6. Every tool and the scope it needs

**Token** is the permission the token must have for the tool to be offered at all; **Role** is the lowest project role
QC-Link will accept for it. The 22 read tools never change anything.

| Tool | Token | Role | What it does |
|---|---|---|---|
| `list_projects`, `get_project`, `search_project` | read | Viewer | find projects, read one, search inside it |
| `list_requirements`, `get_requirement`, `list_uncovered_requirements` | read | Viewer | requirements and the cases that cover them |
| `list_test_folders`, `list_test_cases`, `get_test_case` | read | Viewer | the folder tree, case lists and searches, one case in full |
| `get_shared_steps` | read | Viewer | shared step groups and which cases use them |
| `list_automation_links` | read | Viewer | links from cases to automated tests, with verification state |
| `get_test_cycle`, `list_test_cycles` | read | Viewer | cycles and their results; the list narrows by plan, build and milestone (QC-Link 2.36 / 2.38 / 2.42+) |
| `get_execution_history` | read | Viewer | every attempt at a case, in a cycle or across cycles, newest first, with who ran it, when and which attempt counts; one attempt's change log (QC-Link 2.31+) |
| `list_test_plans`, `get_test_plan` | read | Viewer | test plans (a release's cycles grouped) and one plan in full; `include` adds the rolled-up status, scope and units (QC-Link 2.36+; the rolled-up options 2.40+) |
| `get_milestone_testing` | read | Viewer | what is being tested for a milestone: its plans and cycles with their counts (QC-Link 2.42+) |
| `list_cycle_report_shares` | read | Tester | a cycle's public report links: state, expiry, what each shows, view count (QC-Link 2.51+; never an address) |
| `list_issues`, `get_issue` | read | Viewer | issues (defects) |
| `list_custom_fields` | read | Viewer | a project's custom fields |
| `qc_link_read` | read | Viewer | read-only escape hatch for any other `GET` under the API root |
| `create_test_cycle`, `update_test_cycle_status`, `duplicate_test_cycle`, `update_test_cycle_cases` | read-write | Tester | create, close or reopen, duplicate a cycle; add or drop its cases |
| `set_cycle_results_by_filter` | read-write | Tester | give one result to every manual case of an open cycle that matches a filter (folder, assignee, current status); previewed and confirmed by count first |
| `record_test_results` | read-write | Tester | record `pass`, `fail`, `skipped` or `blocked` (QC-Link 2.30+) in an open cycle; every result is kept as its own attempt |
| `create_test_case`, `update_test_case`, `sync_test_cases` | read-write | Tester | create, change, move or retire cases; bulk push by source ID |
| `link_test_case_requirements`, `link_test_case_issues` | read-write | Tester | link or unlink a case to requirements or issues |
| `link_automation`, `unlink_automation`, `verify_automation_links` | read-write | Tester | add or remove (one at a time) a case's automation link; ask QC-Link to verify links |
| `create_shared_step`, `update_shared_step` | read-write | Tester | create or change a shared step group |
| `create_cycle_report_share` | read-write | Tester | make a public, read-only link to a cycle's results and give you the full address once (QC-Link 2.51+; the company must have turned public reports on) |
| `define_custom_field` | read-write | Project Admin | add a custom field (never edits one) |
| `delete_shared_step` | read-write | Project Admin | delete one **unused** shared step group, confirmed by its exact name |

---

## What you can ask it

Twenty-two tools, grouped by what you are actually trying to do. You do not call them by name — you
ask a question and the assistant picks.

| Getting oriented | |
|---|---|
| `list_projects` | Which projects can I see? |
| `get_project` | Details of one project |
| `search_project` | Find something by text across test cases, requirements and defects at once (requirements need QC-Link API contract 1.1+) |

| What is specified, and what covers it | |
|---|---|
| `list_requirements` | What is this project specified to do — optionally only those mentioning a word (QC-Link API contract 1.1+) |
| `get_requirement` | One requirement, and the test cases covering it |
| `list_uncovered_requirements` | Where is test coverage missing? |

| What is tested | |
|---|---|
| `list_test_folders` | How is this project organised? |
| `list_test_cases` | What cases exist — by folder, status, priority or title search, optionally leaving out deprecated ones (QC-Link API contract 2.18+). Find synced cases by **source ID** (`sourceId`, exact, e.g. `TC-POA-LED-001`), `sourceIdPrefix` (e.g. `TC-POA-LED`) or exact `label`; on contract **2.24+** QC-Link does the narrowing itself and two more arguments work: `sourceRepo` (cases from one source repository) and `customProperty` (custom-field name or key to value, at most 5, e.g. Persona = Property Owner). Below 2.24 those two are refused by name. Every row shows its source ID, labels and **full folder path**, so two folders called "Reports" are told apart. (`search` matches titles only.) On contract **2.25+** each row also carries `versionNumber`, `updatedAt` (when the row was last saved, for any reason) and `updatedBy` (the id of who saved it), and `updatedSince` (ISO 8601 with `Z` or an offset, or a date read as UTC midnight; inclusive; checked before the request) lists only cases saved at or after it, beside every other filter. Below 2.25 `updatedSince` is refused by name and rows are unchanged. |
| `get_test_case` | One case **as its author wrote it** — source ID, labels, preconditions, steps in order, expected result, automation status, full folder path, version, custom-field values by name, the requirements it covers and the issues linked to it (and, on 2.25+, where it came from: `sourceDocumentPath`, `sourceArea`, `sourceSurface`, `sourceDeclaredStatus`, `sourceRationale`, `sourceBlockedBy`, `null` when unset) — by its key (`ECOM-142`, QC-Link API contract 2.9+), its id, or its **source ID** (`TC-ACH-001`, with an optional `sourceRepo` on 2.24+). On contract 2.23+ the issues come from the case itself (complete); below it they are found by a bounded scan of the project's issues and the answer says when it may be incomplete. |
| `get_shared_steps` | The project's **shared step groups** — the reusable blocks of steps that many cases point at ("Log in as Property Owner"). No arguments: every group with its step count and how many cases use it (the first 200, and it says when there are more). With `id` or the exact `name`: the group's steps in order. With `usage: true`: the cases that use it, 100 a page. Works with a read token. |
| `list_cycle_report_shares` | A cycle's **public report links** — each one's state (`active`, `expired`, `revoked`), who made it, when it expires, what it shows, how many times it was viewed and the last four characters of its secret. It never returns an address (QC-Link does not keep it); needs QC-Link 2.51+ |
| `list_automation_links` | Which **automated tests** cases are linked to — a case's links (by id, key or source ID) or every link in the project, each with its state (`valid`, `stale` or `unverified`), the stale reason, the resolved document and when it was last verified. A case's answer also **warns** where its automation status and its links disagree (it never changes anything). At most 100 rows. Coverage and the cases with no automation are read through `qc_link_read` (`/projects/<id>/automation/coverage`, `/projects/<id>/automation/gaps`) |
| `list_custom_fields` | The custom fields a project defines for test cases — name, type, options, whether required |

| How testing went | |
|---|---|
| `list_test_cycles` | What rounds of testing have run? Narrow with `planId` (or `"none"`), `buildId` or `milestoneId` (contracts 2.36 / 2.38 / 2.42+). Add `excludeClosed: true` to leave **closed** cycles out of the list and its total (QC-Link API contract 2.22+; refused by name on an older QC-Link) — the answer says closed cycles were left out, so an empty list means no *open* cycles. Without it every cycle is listed, closed ones included. |
| `get_test_cycle` | One cycle, its executions, and QC-Link's own count by result — each case counted once, with the number of cases whose manual and automated results disagree |
| `get_execution_history` | How has this case done over time? Give a case for every recorded attempt across cycles (narrow by result, cycle, tester, `currentOnly`; plan and build from QC-Link 2.38), or a cycle and an execution for every attempt in that cycle, or `view: "changes"` for one attempt's change log. Newest first, with who ran it and which attempt counts (QC-Link API contract 2.31+) |
| `list_test_plans` | What test plans exist — each groups one release's cycles? Narrow by name, state or milestone (contract 2.36+) |
| `get_test_plan` | One plan with its cycles and builds. `include: ["rollup"]` adds the plan's overall status — each case counted once by its most recent result — and `"scope"` and `"units"` the cases it covers and their verdicts (contract 2.36+; the options 2.40+) |
| `get_milestone_testing` | What is being tested for a milestone: its plans and cycles with their counts (contract 2.42+) |

| What is broken | |
|---|---|
| `list_issues` | What defects exist, each marked open or closed (`statusCategory`) — optionally only the open ones, or only given categories (QC-Link API contract 1.2+) |
| `get_issue` | One defect, and what it touches |

| Anything else | |
|---|---|
| `qc_link_read` | Read a part of QC-Link the tools above do not cover |

`qc_link_read` is how the assistant reaches what has no tool of its own yet: published **result runs** and
their unmatched results, a test case's **version history**, the requirement **traceability matrix**,
**milestones**, and **automation** status. It reads any path under the API root, never another host, and
cannot change anything.

Things people actually ask:

- *What test cases do we have for refunds?*
- *Show me the steps for ECOM-142.* (by key — no need to look up an id first)
- *Which requirements in the payments project have no tests?*
- *How did the last regression cycle go — what failed?*
- *Are there open defects linked to the checkout tests?*

---

## Writing to QC-Link

Needs a **read-write** token (Settings → API tokens, permission *read-write*) and a **Tester** role or
above on the project, exactly as in the web app. Nineteen tools are added; each one tells the assistant that
it **changes QC-Link**, and the assistant is told to say what it will change before it does.

| Tool | What it does |
|---|---|
| `create_test_cycle` | Starts a test cycle from case **keys** (`ECOM-142`), a **folder**, or both. Keys that match nothing are reported; if none match, no cycle is made. A folder, or more than 50 cases, is only **previewed** until the call is repeated with the case count it showed. Dates default to today and 14 days later. |
| `update_test_cycle_status` | Moves a cycle to `planned`, `in_progress`, `completed`, `cancelled` or `closed` — the five statuses the web app offers. **A closed cycle can no longer be changed**: the tool refuses it by name, as the web app does, so the assistant should confirm before closing. Reopening a completed cycle is allowed, and the answer says whether QC-Link moved the cycle's iteration (today it does not). Only the status changes. **If automation is still running for the cycle, QC-Link refuses to close it** (`CYCLE_AUTOMATION_IN_PROGRESS`): the answer says how many runs it counts and to close again once they finish. **If a cycle is already closed** and a change still reaches QC-Link (`CYCLE_CLOSED`), the answer says it can no longer change and points at `duplicate_test_cycle` for a copy. |
| `duplicate_test_cycle` | Makes a **copy** of a cycle — the same cases (each once) and configurations, the original's description, dates and owner — as a **new planned cycle with no results**. The copy **must be named for the work the assistant is doing** (`Regression – payments sprint 14`); the tool never invents a name. A cycle of more than 50 cases is only previewed until the call is repeated with the count shown. To copy **only some** of the cycle's cases, give their keys in `testCaseKeys` (keys that are not in the cycle are reported and skipped). A closed cycle can be copied; an empty one cannot. |
| `set_cycle_results_by_filter` | Gives one result (`pass`, `fail`, `skipped`, `blocked`) to every manual execution of an **open** cycle that matches a filter (folder, assignee, current status). Previewed first: nothing changes until the call is repeated with the shown count and fingerprint. Recorded cases are left alone unless `includeRecorded`; automated results are never touched; up to 1,000 per call. |
| `update_test_cycle_cases` | Adds cases to, and takes cases out of (drops), an **open** cycle, by case key, or adds every case matching a `select` (folder, label, source id, status, priority, text; up to 1,000; previewed and confirmed with a count and fingerprint) — the way to trim a copy to the cases you want to run. A closed cycle is refused. **A case that already has a result is never dropped** (the whole call is refused, naming it). Dropping **more than one** case is only previewed until the call is repeated with the count shown. Dropping takes a case out of this cycle only; it never deletes the case. Keys are looked up in one request on QC-Link 2.50 or newer (up to **200 keys per call**; `create_test_cycle` and `duplicate_test_cycle` use the same one-request lookup but still accept up to 100 keys); on older servers one request per key and **100 per list**. |
| `record_test_results` | Publishes manual results into a cycle by case key: `pass`, `fail` or `skipped`, with notes. **Never into a closed cycle** — its results cannot be changed, so the call is refused and nothing is recorded. Up to **2,000 per call**, sent in requests of 200 with one merged outcome per result; if a later request fails the earlier ones stay recorded and the answer says which results were recorded, failed or not sent, and sending the run again is safe. Recorded as **you**, marked as made through the assistant, and every result gets its own outcome. Sending the same results again changes nothing. `blocked` is not an outcome QC-Link has: it is refused by name — put the blocker in the notes. |
| `create_test_case` | Adds a case with its steps and `customProperties`, in a folder path such as `admin › credit-and-tax › credit-reporting-status` (missing folders are created; existing ones are never renamed, moved or removed). Give it the case's **source ID** (`TC-ADM-0300`) and asking again creates nothing; on 2.24+ the source ID is stored as a real field (with `QC_LINK_SOURCE_REPO`) **and** as the label, and a source ID another case already holds is reported as *already exists*. New cases are `ready`. On 2.25+ it can also record **where the case came from** (see below). |
| `update_test_case` | Changes only the fields you name, on a case found by key, id or source ID. Naming what the case already holds changes nothing. **Moves** a case with `folderPath` or `folderId` (the answer gives the old and new path; no folder is renamed or moved). `customProperties` sets custom-field values by field name and **keeps the values you do not name** (on 2.23+ QC-Link merges them; only values that differ are sent). Setting `status: deprecated` retires a case. A stale edit is refused, not overwritten. On 2.25+ the provenance arguments (below) are changed the same way: naming what the case already holds changes nothing, `null` clears one. |
| `sync_test_cases` | Pushes up to **200 cases per call** on QC-Link 2.24+ (**100** below), each created or updated by its **source ID**: a new case is created, a case that exists is changed in only the fields that differ, and one that already matches is left alone — so sending the same batch twice changes nothing. Each case may carry `folderPath` (a path shared by many cases is created once), `customProperties` and `requirements` (added, never dropped). On 2.24+ the whole batch is one call to QC-Link's own sync and the preview is QC-Link's dry run; the first server-side sync of a project in a session first gives cases created by earlier versions (label, no source ID) their source ID, and says how many (a project with more than 2,000 such cases is refused with instructions). A batch that would write **more than 50** cases is only previewed until the call is repeated with `confirmWrites` set to the count shown. On **2.25+** a case may also carry shared step references, the six provenance arguments and `expectedVersionNumber` (see below), every created, updated or unchanged case reports its `versionNumber`, and the preview shows each changed field's old and new value (`changes`). Failed cases show QC-Link's code in words (`deleted_match`, `conflict`, `folder_not_found`, `requirement_not_found`, `invalid_custom_properties`, `validation_error`, `shared_step_not_found`, `version_conflict`). One failed case does not stop the rest; a refusal that would meet every case (a read-only role, the rate limit) stops the batch and names the cases not reached. Nothing is retried. |
| `define_custom_field` | Adds a custom field for test cases (text, number, select, multiselect, date or boolean; a select needs options, and an option cannot contain a comma). Needs the **Project Admin** role. Asking again for a field that exists returns it unchanged; an existing field is never edited. |
| `link_test_case_requirements` | Makes a case cover requirements (`add`) or stop covering them (`drop`), naming the requirements by id or key (`PROJ-R12`). Dropping removes only the link. On 2.23+ the answer is QC-Link's own list of what linked and what it skipped, each with its reason (not found, deleted, other project, already linked, not linked); below 2.23 it is read back from the case. |
| `link_test_case_issues` | Links a case to issues (`add`) or unlinks it (`drop`), naming issues by id as `list_issues` returns them. An issue of another project, or one that does not exist, is named and not linked. Dropping removes only the link. Answers are read from QC-Link's own result on 2.23+. |
| `create_shared_step` | Creates a **shared step group**: a name (unique in the project), an optional description and at least one step. Asking again for the same group creates nothing; the same name with different steps is never overwritten — it names the group that holds it and points at `update_shared_step`. Cases then use it with `{sharedStep: "<name or id>"}` in `steps` (see below). |
| `update_shared_step` | Changes a group's name, description and steps, found by id or exact name; **the steps you send replace the whole list**, and leaving `steps` out keeps them as they are (a rename or a new description). Every case that uses the group changes with it, so while any case uses it nothing is written until the call is repeated with `confirmUsage` set to the number of cases (the refusal lists the first ten). Sending what the group already holds changes nothing. |
| `create_cycle_report_share` | **Makes a public link to a cycle's results** for someone without a QC-Link account (QC-Link 2.51+). The answer gives the full address **once** — QC-Link keeps only a hash of the secret and cannot show it again — and reminds you that anyone holding it can read the snapshot until it expires. By default it expires in 30 days and hides failure messages, notes, people and build details; ask for any of them with `include`, and for 1 to 90 days with `expiresInDays`. Needs the Tester role and a company that has turned public reports on (a **Company Admin** does that in QC-Link settings; this server cannot). A cycle holds at most 20 active links and you can make 10 an hour. **It cannot revoke a link** — do that in the QC-Link web app. Each call makes a new link. |
| `link_automation` | Links a case to the automated test that covers it: a case id such as `TC-PO-EXP-0015` in a repository already registered in the project (`example-playwright`). The case is named by id, key or source ID. The id must be `TC-<AREA>-NNNN` (uppercase, exactly four digits) and is never repaired; asking again creates nothing. A new link is `unverified` until verified. It never changes the case or its automation status |
| `unlink_automation` | **The second thing this server deletes, narrowly.** Removes one link of one case, by repository and automation case id — never a case, a repository or a run. A link that is not there removes nothing. The case and its automation status are not changed (the answer warns if the status and the remaining links now disagree) |
| `verify_automation_links` | Asks QC-Link to re-check every link in the project against the automation repository. Reports what was checked, valid and stale, and any repository QC-Link could not read (no access token or GitHub App on it) with the reason — those links are **not checked** and keep their state. Lists the stale links by case key |
| `delete_shared_step` | **One of the two things this server deletes.** One group per call, by id, and only when `confirmName` is the group's exact name; QC-Link itself refuses a group that any case still uses (and the answer says how many, and where to read them). Needs the **Project Admin** role. The name can be reused afterwards. |

### Shared steps in cases

A **shared step group** is a named block of steps many cases point at, so a login flow is written once. In
`create_test_case` and `update_test_case` a step may be `{sharedStep: "Log in as Property Owner"}` (the exact name,
or the group's id) instead of an inline step, mixed with inline steps in any order. A name that does not exist is
refused before anything is created, with the nearest names. Repeating an `update_test_case` with the same references
changes nothing; replacing a reference with copies of its steps (or the reverse) is a change and the answer says so.
`get_test_case` marks each step that comes from a group with `sharedStep: {id, name}`; inline steps carry no mark.
Editing a group changes every case that uses it — that is the point, and it is why `update_shared_step` asks you to
confirm the count. Shared steps need no particular QC-Link version for `create_test_case` and `update_test_case`.

On QC-Link API contract **2.25+** `sync_test_cases` takes the same `{sharedStep: "<name or id>"}` steps (the name is resolved here and
sent as the group's id). A case synced twice with the same references is unchanged the second time; changing a group's own steps is
not a change to the case, but changing *which* group, or where it sits, is — and sending inline steps for a case that stores a
reference shows `steps` as changed in the preview before anything is written. A name that matches no group fails **that case only**
(`shared_step_not_found`); the others are still synced.

### Automation links (feature 136)

A case's **status** says *whether* it is automated; a **link** says *by which test*. They are separate, and the assistant
never infers one from the other: it sets what you tell it to, and **warns** when the two disagree (a case marked
`automated` with no link, a link on a `not_automated` case, a stale link). Nothing is changed because of a warning.

- A link is the repository (its slug, such as `example-playwright`, already **registered in the project's Automation tab**)
  and the automation case id, which must be `TC-<AREA>-NNNN`: uppercase area segments and **exactly four digits**
  (`TC-PO-EXP-0015` is linkable; `TC-po-exp-0012` is refused, naming the rule). **On QC-Link API contract 2.27 or newer** the
  rule is wider, matching the ids the automation repositories really use: capital area segments, then a two-to-four-digit number
  and an optional letter (`MC-AT-07`, `AEA-01`, `TC-FIN-PLACEPAY-030`, `TC-EXP-0076a` are linkable). On an older QC-Link, or one whose
  version cannot be read, only the four-digit shape is accepted and a wider id is refused with a message naming contract 2.27.
- `create_test_case`, `update_test_case` and each case of `sync_test_cases` take `automationLinks: [{repo, caseId}]`. The case is
  written first; links are only **added**, a link already there is reported `unchanged`, and a link that cannot be made
  (bad id, unregistered repository, a refusal) is reported on that case and **never fails it**. A sync preview lists the links each
  case would gain. Removing a link is `unlink_automation`, one at a time.
- A new link is `unverified`. `verify_automation_links` makes QC-Link check it; if QC-Link cannot read the repository (no access
  token or GitHub App set on it in the Automation tab) the answer says the links were **not checked**, never that they are fine.
- Linking needs the **Tester** role and a read-write token. Reading links needs neither.

### Where a case came from, and syncing safely (QC-Link 2.25+)

`create_test_case`, `update_test_case` and each case of `sync_test_cases` take six optional text arguments: `sourceDocumentPath`
(1000 characters), `area`, `surface`, `declaredStatus` (200 each), `blockedBy` (500) and `rationale` (5000). Leave one out to keep the
stored value; `null` clears it; a blank value is refused. They are stored under QC-Link's names and `get_test_case` reads them back as
`sourceDocumentPath`, `sourceArea`, `sourceSurface`, `sourceDeclaredStatus`, `sourceRationale` and `sourceBlockedBy` (the same names appear
in a sync's `changed` and `changes`). A value over its limit fails that case in a sync, naming the field.

`sync_test_cases` also takes `expectedVersionNumber` per case — the `versionNumber` you last read (from `list_test_cases`, or the answer of
the previous sync). If someone has saved the case since, it is **not written** (a dry run says so too) and its row reads `version_conflict`
with `storedVersionNumber`, `updatedBy` and `updatedAt`; the other cases are written and the answer counts `versionConflicts`. Nothing is
retried. To overwrite on purpose, send the case again without a version. A case a dry run would create has no version yet.
`list_test_cases` with `updatedSince` is how to read only what changed since the last sync.

**On an older QC-Link** every one of these inputs is refused by name, naming contract 2.25, and nothing is sent: a `sharedStep` step in a
sync, any provenance argument, `expectedVersionNumber`, and `updatedSince`. Calls that use none of them behave as they always did.

### Sharing a cycle's results with someone outside QC-Link (QC-Link 2.51+)

Ask the assistant for a **public link** to a cycle's results — for a stakeholder or client who has no QC-Link account:

> "Give me a shareable link for the Regression 2026.09 cycle." · "Make one that expires in a week and shows failure messages." · "Which public links does this cycle have, and has anyone opened them?"

- **`create_cycle_report_share`** makes the link and gives you the **full address once**. QC-Link keeps only a hash of the secret, so neither it nor
  the assistant can show the address again; copy it from the answer. Anyone who holds the link can read the snapshot until it expires, so send it
  only to the people meant to see it.
- **What it shows.** By default the link expires in **30 days** and hides failure messages, notes, people's names and build details. Say so if you
  want any of them shown (`include`), or a different expiry (1 to 90 days, `expiresInDays`).
- **`list_cycle_report_shares`** lists a cycle's links — active, expired or revoked, who made each, when it expires, what it shows, how many
  times it was opened — and never an address. A read token can use it.
- **Who and when.** You need the **Tester** role on the project, a read-write token to create, and a company that has **turned public reports on**
  (a Company Admin does that in QC-Link settings; the assistant cannot, and tells you so if it is off). A cycle can hold **20 active links**, and
  you can make **10 an hour**. Each request makes a new link.
- **Revoking** a link is done in the QC-Link web app, not by the assistant.

### Running cases again

The results of a **closed** cycle can never be changed — not by you, not by the assistant. Three ways to
run cases again:

1. **The cycle is not closed** — reuse it: mark it `completed`, then reopen it with
   `update_test_cycle_status` (the iteration goes up where QC-Link supports it) and record the new results.
2. **The cycle is closed** — `duplicate_test_cycle` it: the copy is a new planned cycle with the same
   cases and setup, so nothing has to be rebuilt by hand. A closed cycle can be copied.
3. **The cycle is open but should stay as it is** — `duplicate_test_cycle` it and run the copy.

**Only some of the cases?** Say a cycle holds 20 and you want 10 of them again: ask for the copy with those
10 keys (`testCaseKeys` — one step), or copy the whole cycle and take the extra cases out with
`update_test_cycle_cases`, then start executing. Cases can be added the same way. A case that already has a
result is never taken out of a cycle.

### With `example-functional-cases`

Ask in plain words, in the repo, with the QC-Link MCP connected:

- *"Add the cases in `personas/admin/credit-and-tax/credit-reporting-status.md` to project INLOC."*
- *"Create a cycle for the cases in that file."*
- *"TC-ADM-0300 passed, TC-ADM-0301 failed because the message says Required."* (use the QC-Link keys the
  cycle shows, or have the assistant read them from the cycle)
- *"Mark TC-ADM-0302 deprecated in QC-Link."*

How a case in the repository lands in QC-Link:

| In `example-functional-cases` | In QC-Link |
|---|---|
| Heading ID (`TC-ADM-0300`) | the **source ID**, kept as the label `source:TC-ADM-0300`; QC-Link mints its own key |
| Heading title | `title` |
| `personas/<persona>/<module>/<feature>.md` | folder path `persona › module › feature` |
| **Steps** (`N. step \|\| expected`) and **Expected result** | steps (action and expected result); the overall expected result |
| **Preconditions** | `preconditions` |
| `Priority` P1 / P2 / P3 | `high` / `medium` / `low` |
| `Level`, `Category`, `Technique`, `Type` | labels such as `level:component`, `category:negative` |
| `Automation` | `automationStatus` (intent only: `automated`, `partially_automated`, `manual_only`, `not_automated`) |
| Struck-through `~~ID~~` (retired) | `status: deprecated` |
| `runs/<id>/results.csv` row `case_id,status,…,notes` | one result: the QC-Link key, `pass`/`fail`/`skipped`, notes. A `blocked` row is refused by name |

Limits worth knowing. QC-Link allows **1000 requests a minute per token** (it was 300; a QC-Link that has not
been updated yet still enforces 300). Adding a case costs about three requests (find by source ID, folder
lookup, create), so expect roughly **330 cases a minute** (about 100 on a QC-Link still at 300); past that the
assistant is told to wait and nothing is retried for it. Pushing the whole corpus (thousands of
cases) is a later, separate feature. Publishing results is cheap: 200 results are one request.

**A write is never retried by the server.** If a connection drops mid-write you are told the outcome is
unknown — read the cycle or case back before repeating.

## Things worth knowing

**Writing needs a read-write token — and almost nothing deletes.** With a read token the assistant is not
offered any tool that changes QC-Link, and QC-Link would refuse it anyway. Even with a read-write token
there is no tool that deletes a case, folder, cycle or result; retiring a case means setting its status
to deprecated, and its history stays. **The two exceptions are `delete_shared_step`** (one shared step group per
call, with its exact name typed back as confirmation, and QC-Link refuses it while any case uses the group) **and `unlink_automation`** (one automation link of one case per call, never the case).

**It is you, not a service account.** Every request is made as the owner of the token. Your role and
project membership apply exactly as they do in the browser, and QC-Link records the action against
you.

**A refusal is never hidden.** If QC-Link refuses something — wrong role, another company's data, an
expired token — you get an explicit refusal, never an empty list. The tool call comes back as an MCP
error result (`isError: true`) with the reason and what to do about it, so your assistant sees a
failed call, not an answer. "No results" always means no results.

**Answers are trimmed to fit.** Lists come back a page at a time with the total, so a big project
does not fill the assistant's context. Ask for the next page if you need more.

**Cycle counts match QC-Link.** When a case has both a manual and an automated result in a cycle, QC-Link
counts it once, by its worst result. The server reports QC-Link's own totals rather than tallying
executions, so the numbers agree with what you see in the web app; an execution that has both a pass and a
fail among its results is marked `disagreeing`.

**Nothing is cached.** Revoke the token and access stops on the very next request.

**It works with QC-Link API contract 1.x and 2.x; it was built and tested against 2.18 (QC-Link itself is newer, and every later 2.x only adds). Full token reporting needs contract 2.5 or newer, reading a case by key 2.9, and leaving out deprecated cases 2.18.** At startup it asks QC-Link which contract it
speaks (`/api/version`), prints the answer, and refuses to start on any other major — so an older
QC-Link and one on contract 2.0 both work, and a future 3.0 is reported rather than misread.

---

## Revoking access

Revoke the token in **Settings → API tokens** (`<QC-Link web address>/settings?tab=pat`). Effective
immediately, on the next request. Nobody else is affected — the token is only yours, and each of your
tokens can be revoked on its own.

Do this if you think the value has been exposed, or when you stop using the assistant.

---

## When it does not work

| What you see | What it means |
|---|---|
| `QC_LINK_TOKEN is not set` | The env var did not reach the server. In Claude Desktop, check it is inside `env` in the config; restart the assistant after editing. |
| `Neither QC_LINK_API_URL nor QC_LINK_URL is set` | Same, for the address. Set either one (or both). |
| `Could not reach QC-Link at …` | Wrong address, QC-Link is down, or you are off the VPN. This is a **connection** problem, not a credential one. |
| `did not report an API version` | QC-Link is older than this client expects. Ask for QC-Link to be upgraded. |
| `QC-Link speaks API contract X; this client supports contract 1.x or 2.x` | Version skew — QC-Link moved to a major this copy cannot read. Update: from a clone `npm run update`, then restart the assistant (from npm, `npx` may reuse a cached copy — use `qc-link-mcp@latest` once). |
| `QC-Link answered with a redirect` | That path is a browser flow (sign-in, install callback), not data. The redirect is not followed, so the token goes nowhere else. |
| `Unavailable on this QC-Link: …` at startup, or `This QC-Link cannot search requirements by text` / `cannot narrow issues by status` from a tool | Your QC-Link is compatible but older than those filters (requirement search needs contract 1.1, open-issue filtering 1.2; every 2.x has both). Everything else works; the tool says so instead of returning an unfiltered list. Ask for QC-Link to be upgraded. |
| `This QC-Link cannot read a test case by its key` / `cannot leave out deprecated test cases` | Same, for those two (contract 2.9 and 2.18). Find the case with `list_test_cases` and read it by id, or filter by status yourself. |
| `This QC-Link cannot narrow cases by source repository` / `cannot filter cases by custom-field value` | `sourceRepo` and `customProperty` need contract 2.24. Use `sourceId`, `sourceIdPrefix` or `label`, which work on every version, or ask for QC-Link to be upgraded. Everything newer than your QC-Link falls back to the older behaviour; only these two inputs are refused. |
| `already exists` with a source ID (from `create_test_case`) | QC-Link already holds a case with that source ID in this repository (409 `SOURCE_ID_EXISTS`). Nothing was created; change the existing case with `update_test_case`. |
| `No live shared step group named "…" in this project` / `Shared step "…" does not exist in this project (steps[n])` | The group name is not exact (it is case-sensitive) or the group was deleted. The message lists the nearest names; `get_shared_steps` with no arguments lists them all. Nothing was created or changed. |
| `cannot take sharedStep …` / `provenance …` / `expectedVersionNumber …` / `cannot narrow cases by when they were last saved (updatedSince` | These inputs need QC-Link API contract 2.25 (feature 135). Leave them out, or ask for QC-Link to be upgraded; nothing was sent. |
| `give either action (an inline step) or sharedStep (a shared step group), not both` | A step in `steps` mixed the two shapes. Send `{action, …}` or `{sharedStep: "…"}` per step, never both. |
| `Nothing was deleted. Repeat with confirmName` / `QC-Link refused to delete this shared step group because test cases still use it` | `delete_shared_step` needs the group's exact name, and QC-Link will not delete a group a case still uses. Read who uses it with `get_shared_steps` (`usage: true`), move those cases off it, then delete. |
| `Give exactly one of testCaseId or key` | The assistant sent both, or neither. Ask again naming the case's key or id. |
| `QC-Link refused this request` | Authentication worked; your account does not have access to that thing. Not a bug. |

### Token messages

Every message the token handling adds, and what to do. The quoted text is what the server prints.
<!-- token-messages -->

| Message contains | What it means and what to do |
|---|---|
| `does not start with "` | Shape: the value is not a QC-Link token (a GitHub or session token, for instance). Create a token at the token page and copy it whole. |
| `It looks cut short or has extra characters` | Shape: the length is wrong. The paste was cut short or has extra characters; copy the whole token again. |
| `not hexadecimal` | Shape: the token has a stray character. Copy it again without the surrounding quotes. |
| `contains a space or line break inside it` | Shape: the token was split in the middle. A space or newline at either end is fine; inside is not. |
| `fails its built-in check` | Shape: the token's last six characters do not match; it looks cut short or mistyped. Copy it again. |
| `connected to` | Startup report: the instance, the owner's name and role, the company, the permission and the end date. Your email address is never printed. |
| `predates token introspection` | Your QC-Link is older than API contract 2.5, so it cannot say what the token can do or when it ends. Everything still works; ask for QC-Link to be upgraded to see the facts. |
| `could not be verified` | QC-Link could not describe the token (a server error or an unreadable answer). The server started; permission and expiry are unknown. Restart to try again. |
| `This token ends` | Expiry: the token is close to its end (within 7 days, or within a quarter of its lifetime when QC-Link reports when it was created, whichever is sooner). Create a new token, update `QC_LINK_TOKEN` and restart. |
| `This is a Legacy token` | Your token predates named tokens. Create a named token and switch to it. |
| `rejected the configured token and does not say why` | Rejected: QC-Link answers the same way whether the token ended, was withdrawn, never existed or its owner was deactivated, so the server will not guess. Check the token on the token page; create a new one if needed. At startup this stops the server from starting. |
| `expired on ` | Expired: the end date QC-Link reported when the server started has passed. Create a new token and restart. |
| `will not let it change anything` | Read-only: the token's permission is read, and the action needs read-write. Create a read-write token. |
| `QC-Link did not accept this request` | A write was refused for what was sent (the field is named in the message). Nothing was changed; correct the input. |
| `The request may or may not have been applied` | A write's connection dropped. Read the cycle or case back before repeating it. |
| `cannot create, list, rotate or revoke tokens` | Cannot manage tokens: a token never manages tokens. Do it in the QC-Link web app. |
| `This token acts only in one company` | Workspace: the token is for one company and the request is for another. Create a token for the other company. |
| `QC-Link is rate limiting this token's owner` | Rate limited: the server waited as QC-Link asked (up to twice, never more than 30 seconds each) and QC-Link was still limiting. Wait the stated time and ask again. |
| `did not describe itself` | Discovery: QC-Link at that address has no `/.well-known/qc-link.json` (or it was unreadable). Nothing is wrong; the configured address is used. |
| `QC-Link advertises its API at` | Discovery: QC-Link names a different API address from the one you configured. Requests keep going to yours. If it names `localhost`, that is a known QC-Link deployment gap (`qc-link-backend#610`). |

The server writes diagnostics to stderr. In Claude Code, `claude mcp list` shows whether it started.

---

## For developers

```bash
git clone git@github.com:MyTestBase/qc-link-mcp.git
cd qc-link-mcp
npm ci
```

```bash
npm run build            # gate 2 — tsc
npm run lint             # gate 2 — eslint at --max-warnings 0 (no baseline, ever)
npm run test:unit        # gate 3 — vitest over src/
npm run test:integration # gate 4 — needs a running QC-Link (see below)
npm run mcp:dev          # the stdio server, watched
npm run spec:validate    # the active feature against the constitution
```

Integration tests drive the server **through a real MCP client against a real QC-Link** — a unit test
calling a tool handler directly is explicitly not gate 4 here, because it skips the protocol layer
and the tool schemas the model actually sees.

```bash
cd ../qc-link-backend && docker compose up -d postgres redis && npm run dev   # :3000
cd ../qc-link-mcp
QC_LINK_API_URL=http://localhost:3000/api/v1 QC_LINK_TOKEN=qclp_… npm run test:integration
```

Three layers, and they do not blur:

```
tool  ──►  client  ──►  QC-Link REST API
  │          └── speaks HTTP. Knows nothing about MCP.
  └── declares its schema, maps arguments → client call → result
             mapper: API shape → the shape a model reads well
```

A tool that builds a URL, or a client that imports the MCP SDK, has crossed a boundary. There is **no
database driver and there must never be one** — this server reaches QC-Link over HTTP like any other
client, which is what keeps a database credential off your laptop.

Governed by `BRD-INTEG-2` in `qc-link-backend/specs/brds/`. Read [CLAUDE.md](CLAUDE.md) and
[.specify/memory/constitution.md](.specify/memory/constitution.md) before changing anything.

### Releasing

Published on npm as [`qc-link-mcp`](https://www.npmjs.com/package/qc-link-mcp) by
[`.github/workflows/publish.yaml`](.github/workflows/publish.yaml) when a GitHub release is published —
npm trusted publishing, so there is no npm token anywhere, and every version carries provenance.

```bash
npm version patch                            # bumps package.json and tags vX.Y.Z
git push --follow-tags
gh release create vX.Y.Z --generate-notes    # the workflow publishes from here
```

The workflow refuses a tag that does not match `package.json`. Before publishing, `prepublishOnly`
runs build, lint and the unit suite. A release note says which QC-Link API contract the version
requires.
