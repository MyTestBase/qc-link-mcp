---
module: shared-steps
feature: "135"
slug: shared-steps-sync-gaps
brd_sources: [BRD-INTEG-2]
version: 1.0.0
status: Draft                        # Draft → Review → Approved → Maintained → Deprecated
last_updated: 2026-11-05
owner: vishal.tyagi@taazaa.com
coverage_target: 100%
automation_status: 0% automated (0/91) — designed before any code; 84 AUTOMATABLE, 1 SEMI, 6 MANUAL (planned: 93% automatable or partly)
---

# Functional Test Cases: Shared Steps and Case-Sync Gaps

**Spec**: [../../135-shared-steps-sync-gaps/spec.md](../../135-shared-steps-sync-gaps/spec.md) ·
**BDD journeys**: [../../135-shared-steps-sync-gaps/manual_tests_bdd.md](../../135-shared-steps-sync-gaps/manual_tests_bdd.md) ·
**Contracts**: [../../135-shared-steps-sync-gaps/contracts/](../../135-shared-steps-sync-gaps/contracts/)

Black-box cases for feature 135: the shared step tools (Phase A, FR-1..FR-6) and the sync gaps (Phase B, FR-7..FR-12, needing QC-Link contract 2.25). Technique codes: `EP` equivalence partition, `BVA` boundary value, `DT` decision table, `STT` state transition, `EG` error guessing, `PW` pairwise, `UC` use case, `NFR-n` non-functional. FC-SHS-1 to FC-SHS-54 are Phase A (plus the Phase A stub row FC-SHS-80 and the NFR and journey rows FC-SHS-81 onward, which span both phases); FC-SHS-55 to FC-SHS-79 are Phase B and cannot run until backend 135 is merged. Every tool also carries its authorization-inheritance cases (FC rows citing AC-2.4, AC-4.5, NFR-3) and argument-validation cases for invented arguments.

The tool-surface rule (Constitution Principle X): these cases prove this server neither widens nor hides what QC-Link answers; the API rules themselves are proved by backend cases (`../../../../qc-link-backend/specs/functional/`).

| ID | Technique | Action | Expected | Covers | Marker |
|---|---|---|---|---|---|
| FC-SHS-1 | `EP` | List a project holding 3 groups | Each group: id, name, description, step count, cases using it; ordered by name; not truncated | `AC-1.1` | `[AUTOMATABLE]` |
| FC-SHS-2 | `EP` | List a project with no groups | An explicit empty list with total 0 — not a refusal, and says no groups exist | `AC-1.1` | `[AUTOMATABLE]` |
| FC-SHS-3 | `BVA` | List a project with 199, 200 and 201 groups | 200 shows all; 201 shows 200, `truncated: true` and the total 201 with the cut stated | `AC-1.1, NFR-2` | `[AUTOMATABLE]` |
| FC-SHS-4 | `EP` | Read one group by id | Steps in order with action, test data, expected result; usage count | `AC-1.2` | `[AUTOMATABLE]` |
| FC-SHS-5 | `EP` | Read one group by exact name | Same answer as by id | `AC-1.2` | `[AUTOMATABLE]` |
| FC-SHS-6 | `EG` | Give both id and name, or neither a usage flag nor a target for `usage: true` | Refused before any request naming the arguments | `AC-1.2, AC-1.3` | `[AUTOMATABLE]` |
| FC-SHS-7 | `EP` | Ask for the usage of a group used by 3 cases | Cases listed (key, title, status) with `usageCount` 3 | `AC-1.3` | `[AUTOMATABLE]` |
| FC-SHS-8 | `BVA` | Usage of a group used by 100, 101 and 250 cases | Pages of 100; page 2 of 101 holds one case; `usageCount` always the full number; `hasMore` correct | `AC-1.3` | `[AUTOMATABLE]` |
| FC-SHS-9 | `EG` | Ask for a usage page past the last page | Empty page with the true `usageCount`, never presented as 'no users' | `AC-1.3` | `[AUTOMATABLE]` |
| FC-SHS-10 | `EG` | Ask for a name that matches no live group, differing only by case | Not found; nearest names listed including the case variant | `AC-1.4` | `[AUTOMATABLE]` |
| FC-SHS-11 | `EG` | Ask for a deleted group by its old id | Not found, not an empty group | `AC-1.4` | `[AUTOMATABLE]` |
| FC-SHS-12 | `EG` | Use the group id of a project of another company | QC-Link's 404 shown as not found; never a permission error or an empty list | `AC-1.4` | `[AUTOMATABLE]` |
| FC-SHS-13 | `EG` | Pass a non-UUID as `id` | Refused locally with the argument named | `AC-1.4` | `[AUTOMATABLE]` |
| FC-SHS-14 | `EP` | Start with a read-only token | `get_shared_steps` is offered and works; none of the three group write tools is offered | `AC-1.5, AC-2.4` | `[AUTOMATABLE]` |
| FC-SHS-15 | `EP` | Create a group with a name, description and two steps | Created; answer carries id and both steps in order; usage 0 | `AC-2.1` | `[AUTOMATABLE]` |
| FC-SHS-16 | `EP` | Create a group with no description | Created; description empty, not an error | `AC-2.1` | `[AUTOMATABLE]` |
| FC-SHS-17 | `EG` | Create a group whose name a live group already holds | Reported already exists naming that group; nothing created, nothing changed | `AC-2.2` | `[AUTOMATABLE]` |
| FC-SHS-18 | `EP` | Send the identical group (name, description, steps) twice | Second call: already exists and identical; still one group | `AC-2.2, NFR-4` | `[AUTOMATABLE]` |
| FC-SHS-19 | `EP` | Create a group named like a deleted group | Created; the freed name is reusable | `AC-2.2, AC-4.1` | `[AUTOMATABLE]` |
| FC-SHS-20 | `EG` | Create a group with an empty step list | Refused before any request; nothing created | `AC-2.3` | `[AUTOMATABLE]` |
| FC-SHS-21 | `EG` | Create a group with a step whose action is empty or spaces | Refused before any request naming `steps[i].action` | `AC-2.3` | `[AUTOMATABLE]` |
| FC-SHS-22 | `BVA` | Create groups with names of 0, 1, 255 and 256 characters | 0 and 256 refused locally; 1 and 255 created | `AC-2.3` | `[AUTOMATABLE]` |
| FC-SHS-23 | `EG` | Pass an extra, invented argument or a step key such as `shared` | Refused at the boundary naming it | `AC-2.3` | `[AUTOMATABLE]` |
| FC-SHS-24 | `DT` | Create a group as Viewer / Tester / Project Admin / Super Admin on a read-write token | Viewer refused with QC-Link's reason, shown as received; the other roles create | `AC-2.4` | `[AUTOMATABLE]` |
| FC-SHS-25 | `EP` | Update a group no case uses (rename, new steps) | Written; reported updated with before/after step counts | `AC-3.1, AC-3.4` | `[AUTOMATABLE]` |
| FC-SHS-26 | `EP` | Update a group used by 3 cases without `confirmUsage` | Nothing written; 'would change 3 cases'; first ten listed | `AC-3.2` | `[AUTOMATABLE]` |
| FC-SHS-27 | `BVA` | Update a group used by 11 cases without confirmation | Exactly ten cases listed and the total 11 stated | `AC-3.2` | `[AUTOMATABLE]` |
| FC-SHS-28 | `EG` | Update a used group with `confirmUsage` of 2 when 3 use it | Nothing written; refused with the true number | `AC-3.2` | `[AUTOMATABLE]` |
| FC-SHS-29 | `EP` | Update a used group with `confirmUsage` 3 | Written; every case using it shows the new step on its next read | `AC-3.2, AC-3.4` | `[AUTOMATABLE]` |
| FC-SHS-30 | `EG` | Confirm with 3 after a fourth case started using the group | Refused again with 4; stale confirmation never applies | `AC-3.2` | `[AUTOMATABLE]` |
| FC-SHS-31 | `EP` | Update with the same name, description and steps | Reported unchanged; no PUT sent; no usage prompt | `AC-3.3, NFR-4` | `[AUTOMATABLE]` |
| FC-SHS-32 | `EP` | Update with fewer steps (3 to 1) | Answer states the list was replaced, before 3, after 1 | `AC-3.4` | `[AUTOMATABLE]` |
| FC-SHS-33 | `EG` | Rename a group to a name another live group holds | Reported already exists naming it; nothing changed | `AC-3.5` | `[AUTOMATABLE]` |
| FC-SHS-34 | `EG` | Update a group deleted since it was read | Not found | `AC-3.5` | `[AUTOMATABLE]` |
| FC-SHS-35 | `EP` | Delete an unused group with its exact name | Deleted; the name can be used by a new group | `AC-4.1` | `[AUTOMATABLE]` |
| FC-SHS-36 | `EG` | Delete with `confirmName` missing, wrong case, or with trailing space | Nothing deleted; answer gives the exact name and the usage count | `AC-4.2` | `[AUTOMATABLE]` |
| FC-SHS-37 | `EG` | Delete a group used by 2 cases with the right name | QC-Link's 409 shown with the count 2 and the pointer to the usage read; group still exists | `AC-4.3` | `[AUTOMATABLE]` |
| FC-SHS-38 | `EG` | Pass a list of ids, or a comma-joined string, as `id` | Refused before any request; nothing deleted | `AC-4.4` | `[AUTOMATABLE]` |
| FC-SHS-39 | `EP` | Inspect the delete path of the client | Only `/projects/{id}/shared-steps/{uuid}` is accepted; any other path is refused locally | `AC-4.4, NFR-3` | `[AUTOMATABLE]` |
| FC-SHS-40 | `DT` | Delete as Tester / Project Admin on a read-write token | Tester's 403 shown as received and not retried; Admin deletes | `AC-4.5, NFR-3` | `[AUTOMATABLE]` |
| FC-SHS-41 | `EP` | Add a case with steps: group, then one inline step | Case shows the group's steps then the inline step; usage becomes 1 | `AC-5.1` | `[AUTOMATABLE]` |
| FC-SHS-42 | `EP` | Add a case with inline, group, inline, group in that order | Order preserved exactly | `AC-5.1` | `[AUTOMATABLE]` |
| FC-SHS-43 | `EP` | Reference a group by id instead of name | Same result as by name | `AC-5.1` | `[AUTOMATABLE]` |
| FC-SHS-44 | `EG` | Reference a group name that does not exist | Refused by name with nearest names before any folder or case is created | `AC-5.2` | `[AUTOMATABLE]` |
| FC-SHS-45 | `EG` | Reference a group from another project, or a deleted group | Refused by name; no case written with the step missing | `AC-5.2` | `[AUTOMATABLE]` |
| FC-SHS-46 | `EG` | A step with `action` and `sharedStep` together, or neither | Refused before any request naming the step | `AC-5.3` | `[AUTOMATABLE]` |
| FC-SHS-47 | `EP` | Update a case with the steps it already has, references and inline | Unchanged; no new version | `AC-5.4, NFR-4` | `[AUTOMATABLE]` |
| FC-SHS-48 | `EP` | Update a case with the same references in a different order | Reported changed (`steps`) | `AC-5.4` | `[AUTOMATABLE]` |
| FC-SHS-49 | `EG` | Update a case that references a group with inline steps whose text equals the group's | `steps` reported changed with 'references replaced by copies' | `AC-5.5` | `[AUTOMATABLE]` |
| FC-SHS-50 | `EP` | Update a case of inline steps to a reference of a group holding the same text | `steps` reported changed ('copies replaced by a reference') | `AC-5.5` | `[AUTOMATABLE]` |
| FC-SHS-51 | `EP` | Read a case with one group and one inline step | Group-derived steps carry the group name and id; the inline step carries no mark | `AC-6.1` | `[AUTOMATABLE]` |
| FC-SHS-52 | `EP` | Read the same case | All steps present, in order, expanded, whether or not the reader uses the mark | `AC-6.2` | `[AUTOMATABLE]` |
| FC-SHS-53 | `EP` | Read a case with only inline steps | Identical to the answer before this feature | `AC-6.3` | `[AUTOMATABLE]` |
| FC-SHS-54 | `EG` | Read a case with a mark while the group list read is refused | Marks carry the id only with a note; the refusal is not hidden | `AC-6.1` | `[AUTOMATABLE]` |
| FC-SHS-55 | `EP` | Sync twice a case whose steps are a reference and an inline step (contract 2.25) | Second run unchanged | `AC-7.1` | `[AUTOMATABLE]` |
| FC-SHS-56 | `EP` | Change a step inside the group, then sync the same references | Case unchanged; the group edit is not a case change | `AC-7.2` | `[AUTOMATABLE]` |
| FC-SHS-57 | `EP` | Change which group a case references, or its position | Reported updated | `AC-7.2` | `[AUTOMATABLE]` |
| FC-SHS-58 | `EP` | Sync inline steps over a case whose stored steps are a reference (preview, then run) | Preview reports `steps` changed before anything is written | `AC-7.3` | `[AUTOMATABLE]` |
| FC-SHS-59 | `EG` | On contract 2.24, sync a case with a reference step | Refused naming the input and contract 2.25; no request sent; create and update still accept it | `AC-7.4` | `[AUTOMATABLE]` |
| FC-SHS-60 | `EP` | Create, update and sync a case with all six provenance values | Stored and read back by `get_test_case` | `AC-8.1` | `[AUTOMATABLE]` |
| FC-SHS-61 | `EP` | Repeat the sync with the same values, then change one | Unchanged, then that field named as changed | `AC-8.2` | `[AUTOMATABLE]` |
| FC-SHS-62 | `BVA` | Send a provenance value at the limit and one over | At limit stored; over limit fails that case naming the field, the rest written | `AC-8.3` | `[AUTOMATABLE]` |
| FC-SHS-63 | `EG` | On 2.24, send any provenance argument | Refused by name; not ignored; no request sent | `AC-8.4` | `[AUTOMATABLE]` |
| FC-SHS-64 | `EP` | List cases on 2.25 | Each row carries version number, last edit time and editor | `AC-9.1` | `[AUTOMATABLE]` |
| FC-SHS-65 | `PW` | `updatedSince` combined with folder, label, status and paging | Only cases edited at or after the time, intersected with every other filter | `AC-9.2` | `[AUTOMATABLE]` |
| FC-SHS-66 | `BVA` | `updatedSince` equal to a case's last edit and one second after | Inclusive: the case appears for the first, not the second | `AC-9.2` | `[AUTOMATABLE]` |
| FC-SHS-67 | `EG` | Malformed `updatedSince`; on 2.24 any `updatedSince` | Refused before any request; on 2.24 refused by name | `AC-9.3` | `[AUTOMATABLE]` |
| FC-SHS-68 | `EP` | Sync a case naming a version that differs from the stored one | Not written; `version_conflict` with stored version and editor; other cases written; call not failed | `AC-10.1, AC-10.2` | `[AUTOMATABLE]` |
| FC-SHS-69 | `EP` | Sync with the matching version | Written; the row carries the new `versionNumber` | `AC-10.3` | `[AUTOMATABLE]` |
| FC-SHS-70 | `EP` | Sync created, updated and unchanged cases in one call | Every row carries `versionNumber` | `AC-10.3` | `[AUTOMATABLE]` |
| FC-SHS-71 | `EP` | Sync a case with no version after a person edited it | Written as today (the caller chose to overwrite) | `AC-10.4` | `[AUTOMATABLE]` |
| FC-SHS-72 | `EP` | Preview a batch containing a conflict | Conflict reported exactly as the real run would; nothing written | `AC-10.5` | `[AUTOMATABLE]` |
| FC-SHS-73 | `STT` | Case at v3; person edits to v4; sync names v3, then re-reads and syncs naming v4 | Conflict, then written as v5; no lost edit at any step | `AC-10.1, AC-10.3` | `[AUTOMATABLE]` |
| FC-SHS-74 | `EP` | Preview an updated case on 2.25 | Each changed field shows stored and new value | `AC-11.1` | `[AUTOMATABLE]` |
| FC-SHS-75 | `BVA` | Preview a field of 500 and 501 characters | 500 shown in full; 501 shortened to the stated length with `truncated` | `AC-11.1` | `[AUTOMATABLE]` |
| FC-SHS-76 | `BVA` | Sync 50 and 51 writes | 50 applies directly; 51 previewed and needs `confirmWrites` — unchanged rule | `AC-11.2` | `[AUTOMATABLE]` |
| FC-SHS-77 | `EP` | Preview on 2.24 | Field names only, as on `main` | `AC-11.3` | `[AUTOMATABLE]` |
| FC-SHS-78 | `EG` | On 2.24 use each Phase B input in turn | Each refused naming the input and contract 2.25; no request leaves the server | `AC-12.1` | `[AUTOMATABLE]` |
| FC-SHS-79 | `EP` | On 2.24 run the 134 corpus calls with no Phase B input | Answers identical to `main` before this feature | `AC-12.2` | `[AUTOMATABLE]` |
| FC-SHS-80 | `EP` | On a stub reporting 2.18 use all Phase A tools | They work wherever the shared step routes exist | `AC-12.3` | `[AUTOMATABLE]` |
| FC-SHS-81 | `NFR-1` | Count the default read tools and the write tools | 16 read and 14 write; write tools only for a read-write token; every new description reviewed against `contracts/` | `NFR-1` | `[AUTOMATABLE]` |
| FC-SHS-82 | `NFR-1` | Ask a model 'which steps does Log in as Property Owner share, and which cases use it' with the 16 tools offered | It chooses `get_shared_steps` (not `qc_link_read`) and reads usage | `NFR-1` | `[SEMI]` Tool selection is model behaviour: the call sequence is recorded by hand in the live walk; the tool list itself is automated |
| FC-SHS-83 | `NFR-2` | Read a project of 500 groups; a group of 100 steps | 200 rows with the cut stated; the group answer is under 25 KB | `NFR-2` | `[AUTOMATABLE]` |
| FC-SHS-84 | `NFR-2` | Read a group of 100 steps in a real corpus project | Same bound holds against live data | `NFR-2` | `[MANUAL]` Needs a project with the real corpus loaded, which exists only on a QA machine, not in CI |
| FC-SHS-85 | `NFR-3` | Make QC-Link answer 401, 403, 404, 409 and 429 to each group tool in turn | Each shown as received with its reason, not as empty success; a 429 is never retried; no other credential is tried | `NFR-3` | `[AUTOMATABLE]` |
| FC-SHS-86 | `NFR-3` | Viewer creates a group; Tester deletes a group — through a real MCP client | Both refusals reach the client as errors | `NFR-3` | `[MANUAL]` Gate 8 is by definition a real client and real tokens; run in the live walk, recorded in tasks.md |
| FC-SHS-87 | `NFR-4` | Re-send the same create, update and case update twice | No second group and no second case version | `NFR-4` | `[AUTOMATABLE]` |
| FC-SHS-88 | `NFR-4` | Repeat the create and the case update against a live QC-Link | Still one group, one case version | `NFR-4` | `[MANUAL]` Needs the live QC-Link of the walk; the unit equivalent is automatable above |
| FC-SHS-89 | `UC` | Tester builds the library: create 'Log in as Property Owner', create 40 cases using it, change one step in the group with one confirmation | All 40 cases show the new step; one update; SC-2 | `FR-1, FR-2, FR-3, FR-5, FR-6` | `[MANUAL]` A 40-case journey across roles with real data is the gate-8 walk |
| FC-SHS-90 | `UC` | Retire a group: unlink every case, delete it, create a new group with the same name | Delete refused while used; allowed after; name reused | `FR-4, FR-5` | `[MANUAL]` Cross-step journey proven in the live walk |
| FC-SHS-91 | `UC` | Run the functional-cases sync twice over a corpus built from groups (2.25) | Second run reports every case unchanged; a human-edited case is left alone | `FR-7, FR-10` | `[MANUAL]` Needs the functional-cases corpus and QC-Link 2.25; SC-3 and SC-4 |

## Coverage

- **Requirements**: 12/12 FR, 4/4 NFR and 49/49 acceptance criteria have at least one case (100%); no uncovered requirement.
- **Cases**: 91 designed — 84 `[AUTOMATABLE]`, 1 `[SEMI]`, 6 `[MANUAL]` (each with its reason in the Marker column). **Automated today: 0 of 91 (0%)** — nothing is built; the benchmark is 90–95% of designed cases, and the planned figure is 92.3% fully automatable (93.4% counting `[SEMI]` as partly), which is at or above the 90% benchmark.
- **Phase B cases** (FR-7..FR-12): 25 cases (FC-SHS-55 to FC-SHS-79) are blocked on backend 135 and cannot be executed before contract 2.25 exists.
- **Gap list**: the live-walk-only items are the three `[MANUAL]` journeys, the corpus-size read, the Viewer/Tester real-client refusals and the live idempotence double call; tool *selection* by a model (FC-SHS-82) is `[SEMI]`. The 2.18 behaviour is proven against a stub, not a real 2.18 build (none is available in this workspace).
