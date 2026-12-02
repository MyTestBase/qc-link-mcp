---
module: write-surface
feature: "128"
slug: mcp-write-surface
brd_sources: [BRD-INTEG-2]
version: 1.0.0
status: Draft                        # Draft → Review → Approved → Maintained → Deprecated
last_updated: 2026-11-02
owner: vishal.tyagi@taazaa.com
coverage_target: 100%
automation_status: 0% automated (0/30) — unit tests cover most; the live walk is manual
---

# Functional Test Cases: MCP Write Surface

**Spec**: [../../128-mcp-write-surface/spec.md](../../128-mcp-write-surface/spec.md)

Black-box cases for the write tools: create a cycle, publish results, add and update a case. Every
case names the acceptance criterion it proves. Technique codes: `EP` equivalence partition, `BVA`
boundary value, `EG` error guessing, `NFR-1` non-functional, `UC` use case.

| ID | Technique | Action | Expected | Covers |
|---|---|---|---|---|
| FC-WRT-1 | `EP` | Start with a read-write token | Read tools and the four write tools are advertised | `AC-1.1` |
| FC-WRT-2 | `EP` | Start with a read token | Only the 14 read tools are advertised | `AC-1.2` |
| FC-WRT-3 | `EG` | Start against a QC-Link older than contract 2.5 (permission unknown) | No write tool is advertised | `AC-1.2` |
| FC-WRT-4 | `EP` | Create a cycle from three keys | Cycle holds exactly those cases; count and id returned | `AC-2.1` |
| FC-WRT-5 | `EG` | Create a cycle from keys of which one does not exist | Missing key listed; cycle made from the rest | `AC-2.2` |
| FC-WRT-6 | `EG` | Create a cycle from keys none of which exist | No cycle is created | `AC-2.2` |
| FC-WRT-7 | `BVA` | Create a cycle from a folder of 3 live and 1 deprecated case | Preview shows 3 and creates nothing; confirming 3 creates it without the deprecated case | `AC-2.3` |
| FC-WRT-8 | `BVA` | Select 50 and then 51 cases | 51 is previewed first; 50 by keys is created directly | `AC-2.4` |
| FC-WRT-9 | `EP` | Create a cycle with no dates | Starts today, ends 14 days later, and the answer says so | `AC-2.5` |
| FC-WRT-10 | `EG` | Create a cycle as a Viewer | Refused with QC-Link's reason; no cycle exists | `AC-2.6` |
| FC-WRT-11 | `EP` | Record pass, fail with notes and skipped for three cases | Each recorded as the user with origin manual_assistant; cycle counts move | `AC-3.1` |
| FC-WRT-12 | `EP` | Record a batch where one key is unknown | Per-item outcomes; the unknown is unmatched; batch reported partial | `AC-3.2` |
| FC-WRT-13 | `EP` | Send the same batch twice | Second time every result is a duplicate; counts unchanged | `AC-3.3` |
| FC-WRT-14 | `EG` | Send a result with status blocked among others | blocked refused by name; the others are sent; positions kept | `AC-3.4` |
| FC-WRT-15 | `BVA` | Send 200 and 201 results | 200 accepted; 201 refused at the boundary naming the limit | `AC-3.5` |
| FC-WRT-16 | `EG` | Send a result for a case not in the cycle, or a cycle of another project | Unmatched or not_found; never a success | `AC-3.6` |
| FC-WRT-17 | `EP` | Add a case with steps and a folder path that does not exist | Case created ready in the last folder; created folders named | `AC-4.1, AC-4.2` |
| FC-WRT-18 | `EP` | Add the same source ID again | Nothing created; the existing key returned | `AC-4.3` |
| FC-WRT-19 | `EG` | Add source ID TC-1 when TC-10 exists | TC-1 is created: a substring label match is not a match | `AC-4.3` |
| FC-WRT-20 | `EG` | Add a case with an empty title, an empty step action, or an unknown priority | Refused at the boundary naming the field | `AC-4.5` |
| FC-WRT-21 | `EP` | Change a case's priority by source ID | Only priority changes; version advances; fields listed | `AC-5.1` |
| FC-WRT-22 | `EP` | Name the values the case already holds | Nothing sent; no version created | `AC-5.2` |
| FC-WRT-23 | `EP` | Set a case's status to deprecated | Retired, history kept; no delete path exists | `AC-5.3, AC-5.5` |
| FC-WRT-24 | `EG` | Update a case of another project or an unknown key | Refused as not found | `AC-5.4` |
| FC-WRT-25 | `EG` | Update while someone else saved a newer version | Refused as a conflict; not overwritten | `AC-6.1` |
| FC-WRT-26 | `EG` | A write is rate limited or its connection drops | Reported once, never retried; unknown outcome said when it is | `AC-6.3` |
| FC-WRT-27 | `EG` | Read-only token's POST sent straight to QC-Link | 403 TOKEN_READ_ONLY | `AC-6.2` |
| FC-WRT-28 | `NFR-1` | Read every tool name, schema and description in the write group | No delete anywhere except `delete_shared_step` (feature 135); every description starts CHANGES QC-LINK | `AC-6.4, AC-7.3` |
| FC-WRT-29 | `NFR-1` | Scan every result, log line and error of a write session | The token never appears | `AC-6.5` |
| FC-WRT-30 | `UC` | A QA follows the README from a read-write token to a published result | Completes without help; the field mapping is enough to add a case | `AC-7.1, AC-7.2` |

## Coverage

Every acceptance criterion of `FR-1`…`FR-7` appears in at least one case. Walked live on 2026-11-02
(see `tasks.md` T4.V): FC-WRT-1, 2, 4, 5, 7, 11, 12, 13, 14, 17, 18, 21, 22, 23, 24, 27. Not walked live:
FC-WRT-3, 8, 10, 15, 19, 25, 26, 29 and 30 are proven by unit tests or still pending a QA.
