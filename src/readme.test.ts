import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * FR-10 - the README and CLAUDE.md say what the code does. The messages table is checked against the
 * source so a reworded message cannot leave the README describing text that no longer exists.
 */
const root = process.cwd();
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const claudeMd = readFileSync(join(root, 'CLAUDE.md'), 'utf8');

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
    });
const source = sourceFiles(join(root, 'src'))
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n');

describe('FR-10: README configuration docs', () => {
    it('[FR-10] AC-10.1 FC-TOK-64: names the three variables and the token page pattern', () => {
        for (const part of ['QC_LINK_API_URL', 'QC_LINK_URL', 'QC_LINK_TOKEN', '/settings?tab=pat']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-10] AC-10.2 FC-TOK-65: explains name, the four expiries and default, read vs read-write, one company', () => {
        for (const part of ['**Name**', '7 days, 30 days, 90 days or 1 year', 'default is **7 days**', 'read-write', 'one company']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-10] AC-10.3 FC-TOK-66: every message in the table exists verbatim in the source', () => {
        const table = readme.split('<!-- token-messages -->')[1]?.split('The server writes diagnostics')[0] ?? '';
        const messages = [...table.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1] ?? '');
        expect(messages.length).toBeGreaterThanOrEqual(18);
        for (const message of messages) {
            expect({ message, inSource: source.includes(message) }).toEqual({ message, inSource: true });
        }
    });

    it('[FR-10] AC-10.3: the table covers every category the spec names', () => {
        for (const category of ['Shape', 'Startup report', 'Expiry', 'Rejected', 'Expired', 'Read-only', 'Cannot manage tokens', 'Workspace', 'Rate limited']) {
            expect(readme).toContain(`${category}:`);
        }
    });

    it('[FR-10] AC-10.4 FC-TOK-67: says a rotated or replaced token needs a restart; no Profile-page steps remain', () => {
        expect(readme).toMatch(/rotated or replaced token needs a restart/);
        expect(readme).not.toMatch(/Profile → Personal Access Token/);
    });

    it('[FR-10] AC-10.5 FC-TOK-68: CLAUDE.md names QC_LINK_URL and no longer says "Profile page"', () => {
        expect(claudeMd).toContain('QC_LINK_URL');
        expect(claudeMd).not.toMatch(/Profile page/);
    });
});

describe('FR-5 (feature 129): the cycle-status docs say what the tools do', () => {
    it('[FR-5] AC-5.1: the README lists both tools, the five statuses, the closed rule, and that the copy is named for the task', () => {
        for (const part of ['update_test_cycle_status', 'duplicate_test_cycle', '`planned`, `in_progress`, `completed`, `cancelled` or `closed`', 'A closed cycle can no longer be changed', 'new planned cycle with no results', 'must be named for the work the assistant is doing']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-5] AC-5.3: the README and CLAUDE.md say how many write tools there are and that nothing deletes but the one named exception (count 11 -> 14 by feature 135, 17 by feature 136)', () => {
        expect(readme).toContain('Seventeen tools are added');
        expect(readme).toMatch(/almost nothing deletes/);
        expect(claudeMd).toMatch(/seventeen write tools/i);
        expect(claudeMd).toContain('Nothing deletes except two narrow things');
    });
});

describe('FR-6 (feature 129): the README says closed cycles keep their results', () => {
    it('[FR-6] AC-6.1: the README states results of a closed cycle cannot be changed and lists the three ways to run cases again', () => {
        for (const part of ['Never into a closed cycle', 'The results of a **closed** cycle can never be changed', 'Running cases again', 'A closed cycle can be copied']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-6] CLAUDE.md records the closed-cycle rule', () => {
        expect(claudeMd).toContain('the results of a closed cycle can never be changed');
    });
});

describe('FR-7 (feature 129): the README describes trimming a cycle', () => {
    it('[FR-7] AC-7.1: the README lists update_test_cycle_cases, the subset copy, and the never-drop-a-result rule', () => {
        for (const part of ['update_test_cycle_cases', '`testCaseKeys`', 'is never dropped', 'Only some of the cases?']) {
            expect(readme).toContain(part);
        }
    });
});


describe('FR-9 (feature 131): the case-sync docs say what the tools do', () => {
    it('[FR-9] AC-9.3: the README names every new tool and the source ID, folder path and preview rules', () => {
        for (const part of ['sync_test_cases', 'define_custom_field', 'link_test_case_requirements', 'link_test_case_issues', 'list_custom_fields', 'sourceIdPrefix', 'full folder path', 'confirmWrites', 'more than 50']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-9] AC-9.3: CLAUDE.md records feature 131 and the new counts', () => {
        expect(claudeMd).toContain('131-mcp-case-sync');
        expect(claudeMd).toMatch(/21 read tools/);
    });
});


describe('FR-4, NFR-1 (feature 135): the docs say what the tool surface is, and write the delete exception down', () => {
    it('[NFR-1] the README names every shared step tool and the shared step reference syntax', () => {
        for (const part of ['get_shared_steps', 'create_shared_step', 'update_shared_step', 'delete_shared_step', 'confirmUsage', 'confirmName', '{sharedStep:']) {
            expect(readme).toContain(part);
        }
    });

    it('[FR-4][136 FR-3] AC-4.1: the README and CLAUDE.md say delete_shared_step and unlink_automation are the two exceptions to "nothing deletes"', () => {
        expect(readme).toContain('The two exceptions are `delete_shared_step`');
        expect(readme).toContain('and `unlink_automation`**');
        expect(claudeMd).toContain('Nothing deletes except two narrow things');
        expect(claudeMd).toContain('The delete exceptions, written down');
        expect(claudeMd).not.toMatch(/Nothing deletes, ever\.\s*\n\n/);
    });

    it('[NFR-1] CLAUDE.md states the counts: 21 read tools and seventeen write tools', () => {
        expect(claudeMd).toMatch(/21 read tools/);
        expect(claudeMd).toMatch(/seventeen write tools/);
    });

    it('[NFR-1] the README states the counts: twenty-one read tools and seventeen write tools', () => {
        expect(readme).toContain('Twenty-one tools, grouped');
        expect(readme).toContain('Seventeen tools are added');
    });

    it('[FR-12] the active-feature block keeps 135 honest: Phase A and Phase B built and merged, contract 2.25, and names the 129 amendment in flight', () => {
        const block = claudeMd.split('<!-- ACTIVE FEATURE')[1]?.split('<!-- /ACTIVE FEATURE -->')[0] ?? '';
        expect(block).toContain('135-shared-steps-sync-gaps');
        expect(block).toMatch(/Phase A is built/);
        expect(block).toMatch(/Phase B is built/);
        expect(block).not.toMatch(/Phase B is blocked/);
        expect(block).toContain('2.25');
        expect(block).toContain('129-mcp-cycle-status');
        expect(block).toMatch(/excludeClosed/);
    });

    it('[FR-7] FR-8 FR-9 FR-10 FR-11 FR-12: the README documents every Phase B input and the version guard', () => {
        for (const part of ['updatedSince', 'expectedVersionNumber', 'version_conflict', 'versionConflicts', 'sourceDocumentPath', '`area`', '`surface`', '`declaredStatus`', '`blockedBy`', '`rationale`', 'shared_step_not_found', 'old and new value', 'contract **2.25']) {
            expect(readme).toContain(part);
        }
        expect(readme).not.toContain('does not take references yet');
    });

    it('[FR-12] CLAUDE.md records that NEWEST_USED_CONTRACT is 2.25', () => {
        expect(claudeMd).toMatch(/`NEWEST_USED_CONTRACT` 2\.25/);
        expect(claudeMd).not.toMatch(/`NEWEST_USED_CONTRACT` stays 2\.24/);
    });
});

describe('135: the README states the scope of access', () => {
    const scope = readme.slice(readme.indexOf('## What the assistant is allowed to do'), readme.indexOf('## What you can ask it'));

    it('[FR-4] NFR-1: has the access section, placed before the tool tables', () => {
        expect(readme.indexOf('## What the assistant is allowed to do')).toBeGreaterThan(-1);
        expect(readme.indexOf('## What the assistant is allowed to do')).toBeLessThan(readme.indexOf('## What you can ask it'));
        expect(scope.length).toBeGreaterThan(1000);
    });

    it('[NFR-1] says what a read token and a read-write token are offered, with the real counts', () => {
        expect(scope).toContain('21 read tools');
        expect(scope).toContain('17 write tools');
        expect(scope).toContain('38 in all');
    });

    it('[FR-4] names the roles: Viewer reads, Tester writes, Project Admin also defines fields and deletes a group', () => {
        expect(scope).toMatch(/\*\*Viewer\*\*/);
        expect(scope).toMatch(/\*\*Tester\*\*/);
        expect(scope).toMatch(/\*\*Project Admin\*\*[^\n]*`define_custom_field`[^\n]*`delete_shared_step`/);
    });

    it('[FR-4] says the only deletion is one unused shared step group, and a closed cycle never changes', () => {
        expect(scope).toContain('**Delete anything except one unused shared step group or one automation link.**');
        expect(scope).toContain('**Change a closed cycle**');
        expect(scope).toMatch(/It cannot create, edit or delete a requirement/);
    });

    it('[NFR-1] every tool in the write table appears in the README access text or tool tables', () => {
        for (const name of ['create_test_cycle', 'update_test_cycle_status', 'duplicate_test_cycle', 'update_test_cycle_cases', 'record_test_results', 'create_test_case', 'update_test_case', 'sync_test_cases', 'define_custom_field', 'link_test_case_requirements', 'link_test_case_issues', 'create_shared_step', 'update_shared_step', 'delete_shared_step', 'link_automation', 'unlink_automation', 'verify_automation_links', 'list_automation_links']) {
            expect(readme).toContain(`\`${name}\``);
        }
    });

    it('[FR-3] says update_shared_step keeps the steps when steps is left out', () => {
        expect(readme).toMatch(/leaving `steps` out keeps them/);
    });
});

describe('FR-8, FR-9 (feature 129 amendment 0.5.0): the README documents excludeClosed and the coded refusals', () => {
    it('[FR-8] list_test_cycles documents excludeClosed, its contract and that closed cycles are then left out', () => {
        const row = readme.split('\n').find((line) => line.startsWith('| `list_test_cycles`')) ?? '';
        expect(row).toContain('excludeClosed');
        expect(row).toContain('2.22');
    });

    it('[FR-9] the cycle-status row says what happens when automation is still running and when a cycle is closed', () => {
        const row = readme.split('\n').find((line) => line.startsWith('| `update_test_cycle_status`')) ?? '';
        expect(row).toContain('automation');
        expect(row).toContain('duplicate_test_cycle');
    });
});


describe('FR-6, FR-7, FR-8 (feature 136): the docs say how automation links work', () => {
    it('[FR-8] the README names the four tools and the id rule, and says a link is never made from a status', () => {
        for (const part of ['list_automation_links', 'link_automation', 'unlink_automation', 'verify_automation_links', 'TC-<AREA>-NNNN', 'exactly four digits', 'automationLinks: [{repo, caseId}]']) {
            expect(readme).toContain(part);
        }
        expect(readme).toContain('never infers one from the other');
    });

    it('[FR-3] feature 137 AC-3.1: the README states the wider id rule, an example and the contract it needs', () => {
        expect(readme).toContain('MC-AT-07');
        expect(readme).toContain('two-to-four-digit number');
        expect(readme).toContain('API contract 2.27 or newer');
    });

    it('[FR-7] AC-7.5: the README says a disagreement between status and links only warns, and nothing is changed because of a warning', () => {
        expect(readme).toContain('**warns** when the two disagree');
        expect(readme).toContain('Nothing is changed because of a warning');
    });

    it('[FR-6] T-4: the README says a link that cannot be made never fails its case, and links are only added', () => {
        expect(readme).toContain('**never fails it**');
        expect(readme).toMatch(/links are only \*\*added\*\*/);
    });

    it('[FR-5] the README says an unreadable repository means links were not checked, never that they are fine', () => {
        expect(readme).toContain('**not checked**');
    });

    it('[FR-4] D-2: the README says coverage and gaps are read through qc_link_read, with their paths', () => {
        expect(readme).toContain('/projects/<id>/automation/coverage');
        expect(readme).toContain('/projects/<id>/automation/gaps');
    });

    it('[136] CLAUDE.md records the feature and the next free number', () => {
        expect(claudeMd).toContain('136-mcp-automation-links');
        expect(claudeMd).toMatch(/\*\*Next free feature number: \d+\.\*\*/);
        expect(claudeMd).toContain('WARN ONLY');
    });
});
