import { describe, it, expect } from 'vitest';
import { listAutomationLinks } from './automationLinks.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 136 — the automation-link tools, against `qc-link-backend`'s shapes: a link is
 * `AutomationLinkService.toView`, a list is `{ success, data: [...] }`, a case is the bare row with
 * `automationStatus`.
 */
const P = '/projects/p1';
const link = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'l-1',
    testCaseId: 'tc-1',
    automationRepositoryId: 'r-1',
    repositorySlug: 'example-playwright',
    caseId: 'TC-PO-EXP-0015',
    verificationState: 'valid',
    staleReason: null,
    supersededBy: null,
    resolvedPath: 'docs/manual-test-cases/propertyOwner/expenses.md',
    lastVerifiedAt: '2026-11-11T09:50:54.953Z',
    createdAt: '2026-11-06T12:21:19.206Z',
    ...over,
});
const caseRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'tc-1',
    key: 'IFC-1',
    title: 'Expense is saved',
    automationStatus: 'automated',
    ...over,
});

interface Listed {
    scope: 'project' | 'case';
    total: number;
    unverified: number;
    valid: number;
    stale: number;
    shown: number;
    remaining?: number;
    case?: { id: string; key: string; title: string; automationStatus: string };
    links: Array<Record<string, unknown>>;
    warnings?: Array<{ code: string; message: string }>;
    note?: string;
}

describe('[FR-1] list_automation_links', () => {
    it('[AC-1.1] with the project only, returns every link as QC-Link holds it', async () => {
        const { client, calls } = fakeClient({ [`${P}/automation/links`]: ok({ success: true, data: [link()] }) });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.scope).toBe('project');
        expect(out.total).toBe(1);
        expect(out.links[0]).toEqual(
            expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', verificationState: 'valid', resolvedPath: 'docs/manual-test-cases/propertyOwner/expenses.md' })
        );
        expect(calls.map((c) => c.path)).toEqual([`${P}/automation/links`]);
    });

    it('[AC-1.4] counts unverified links, so "no stale links" is never read as "all verified"', async () => {
        const { client } = fakeClient({
            [`${P}/automation/links`]: ok({
                data: [link(), link({ id: 'l-2', caseId: 'TC-PO-EXP-0016', verificationState: 'unverified', resolvedPath: null, lastVerifiedAt: null }), link({ id: 'l-3', caseId: 'TC-PO-EXP-0017', verificationState: 'stale', staleReason: 'id_absent' })],
            }),
        });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out).toEqual(expect.objectContaining({ total: 3, valid: 1, unverified: 1, stale: 1 }));
        expect(out.note).toContain('1 not yet verified');
    });

    it('[AC-1.5] a project with no links is an empty list and says so, not an error', async () => {
        const { client } = fakeClient({ [`${P}/automation/links`]: ok({ success: true, data: [] }) });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.total).toBe(0);
        expect(out.links).toEqual([]);
        expect(out.note).toContain('no automation links');
    });

    it('[NFR-1] a reply is capped at 100 rows and says how many more exist', async () => {
        const many = Array.from({ length: 130 }, (_, i) => link({ id: `l-${i}`, caseId: `TC-A-${String(i).padStart(4, '0')}` }));
        const { client } = fakeClient({ [`${P}/automation/links`]: ok({ data: many }) });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.total).toBe(130);
        expect(out.shown).toBe(100);
        expect(out.remaining).toBe(30);
        expect(out.links).toHaveLength(100);
        expect(out.valid).toBe(130);
    });

    it('[AC-1.2] for a case named by id, returns only that case\'s links', async () => {
        const { client, calls } = fakeClient({
            [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }),
            [`${P}/test-cases/tc-1/automation-links`]: ok({ data: [link()] }),
        });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(out.scope).toBe('case');
        expect(out.case).toEqual({ id: 'tc-1', key: 'IFC-1', title: 'Expense is saved', automationStatus: 'automated' });
        expect(out.links).toHaveLength(1);
        expect(out.warnings).toEqual([]);
        expect(calls.map((c) => c.path)).toEqual([`${P}/test-cases/tc-1`, `${P}/test-cases/tc-1/automation-links`]);
    });

    it('[AC-1.2] a case with no links returns an empty list and says so', async () => {
        const { client } = fakeClient({
            [`${P}/test-cases/tc-1`]: ok({ data: caseRow({ automationStatus: 'manual_only' }) }),
            [`${P}/test-cases/tc-1/automation-links`]: ok({ data: [] }),
        });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(out.links).toEqual([]);
        expect(out.note).toContain('has no automation links');
        expect(out.warnings).toEqual([]);
    });

    it('[AC-7.1] a case marked automated with no link carries the warning, and nothing is written', async () => {
        const { client } = fakeClient({
            [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }),
            [`${P}/test-cases/tc-1/automation-links`]: ok({ data: [] }),
        });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(out.warnings?.map((w) => w.code)).toEqual(['automated_without_link']);
    });

    it('[AC-7.3] a stale link on a case is warned about with its reason', async () => {
        const { client } = fakeClient({
            [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }),
            [`${P}/test-cases/tc-1/automation-links`]: ok({ data: [link({ verificationState: 'stale', staleReason: 'superseded', supersededBy: 'TC-PO-EXP-0100' })] }),
        });
        const out = parse<Listed>(await listAutomationLinks.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(out.warnings?.[0]?.code).toBe('stale_link');
        expect(out.warnings?.[0]?.message).toContain('TC-PO-EXP-0100');
    });

    it('[AC-1.2] naming two selectors is refused, with no request', async () => {
        const { client, calls } = fakeClient({});
        const out = refusalOf(await listAutomationLinks.run(client, { projectId: 'p1', testCaseId: 'tc-1', key: 'IFC-1' }));
        expect(out.reason).toBe('invalid_arguments');
        expect(calls).toHaveLength(0);
    });

    it('[AC-8.2] an older QC-Link without the routes says so in words', async () => {
        const { client } = fakeClient({ [`${P}/automation/links`]: refused(404) });
        const out = refusalOf(await listAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.text).toContain('does not offer automation links');
    });

    it('[AC-8.1][AC-1.3] a refusal is shown as received', async () => {
        const { client } = fakeClient({ [`${P}/automation/links`]: refused(403) });
        expect(refusalOf(await listAutomationLinks.run(client, { projectId: 'p1' })).reason).toBe('refused');
    });

    it('[AC-4.4] the description names the coverage and gaps paths served through qc_link_read, and it is a read', () => {
        expect(listAutomationLinks.description).toContain('/projects/<id>/automation/coverage');
        expect(listAutomationLinks.description).toContain('/projects/<id>/automation/gaps');
        expect(listAutomationLinks.description).toContain('qc_link_read');
        expect(listAutomationLinks.description).not.toContain('CHANGES QC-LINK');
    });
});

import { linkAutomation } from './automationLinks.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';

const REPOS = `${P}/automation/repositories`;
const LINKS = `${P}/test-cases/tc-1/automation-links`;
const repos = ok({ success: true, data: [{ id: 'r-1', slug: 'example-playwright' }] });
const base = { projectId: 'p1', testCaseId: 'tc-1', repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' };

interface Linked {
    linked: boolean;
    alreadyLinked: boolean;
    link: Record<string, unknown>;
    case: { id: string; key: string };
    warnings: Array<{ code: string }>;
}

describe('[FR-2] link_automation', () => {
    it('[AC-2.1] creates the link and names the repository, the id and the case; the case is not touched', async () => {
        const { client, writes } = fakeWriteClient(
            { [REPOS]: repos, [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }), [LINKS]: ok({ data: [] }) },
            { [`POST ${LINKS}`]: ok({ success: true, data: link({ verificationState: 'unverified', resolvedPath: null, lastVerifiedAt: null }) }) }
        );
        const out = parse<Linked>(await linkAutomation.run(client, base));
        expect(out.linked).toBe(true);
        expect(out.alreadyLinked).toBe(false);
        expect(out.link).toEqual(expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', verificationState: 'unverified' }));
        expect(out.case).toEqual({ id: 'tc-1', key: 'IFC-1', title: 'Expense is saved' });
        expect(writes).toEqual([{ method: 'POST', path: LINKS, body: { repositorySlug: 'example-playwright', caseId: 'TC-PO-EXP-0015' } }]);
    });

    it('[AC-2.2] the same call again creates nothing and says alreadyLinked with the existing link', async () => {
        const { client, writes } = fakeWriteClient({ [REPOS]: repos, [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }), [LINKS]: ok({ data: [link()] }) }, {});
        const out = parse<Linked>(await linkAutomation.run(client, base));
        expect(out.linked).toBe(false);
        expect(out.alreadyLinked).toBe(true);
        expect(out.link).toEqual(expect.objectContaining({ id: 'l-1', verificationState: 'valid' }));
        expect(writes).toHaveLength(0);
    });

    it.each(['TC-FIN-PLACEPAY-030', 'TC-po-exp-0012'])('[AC-2.3] %s is refused before any request, quoting the rule', async (caseId) => {
        const { client, reads, writes } = fakeWriteClient({}, {});
        const out = refusalOf(await linkAutomation.run(client, { ...base, caseId }));
        expect(out.reason).toBe('invalid_arguments');
        expect(out.text).toContain('exactly four digits');
        expect(out.text).toContain('TC-PO-EXP-0015');
        expect(reads).toHaveLength(0);
        expect(writes).toHaveLength(0);
    });

    it('[FR-1] feature 137 AC-1.1: on contract 2.27 MC-AT-07 is linked; on 2.26 it is refused locally naming 2.27', async () => {
        const mockRepo = { data: [{ id: 'r2', slug: 'in-playwright-mock', granularity: 'case' }] };
        const wideBase = { ...base, repo: 'in-playwright-mock', caseId: 'MC-AT-07' };
        const old = fakeWriteClient({}, {}, '2.26');
        const refused = refusalOf(await linkAutomation.run(old.client, wideBase));
        expect(refused.reason).toBe('invalid_arguments');
        expect(refused.text).toContain('2.27');
        expect(old.writes).toHaveLength(0);
        expect(old.reads).toHaveLength(0);

        const wide = fakeWriteClient({ [REPOS]: ok(mockRepo), [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }), [LINKS]: ok({ data: [] }), }, { [`POST ${LINKS}`]: ok({ data: link() }) }, '2.27');
        const out = await linkAutomation.run(wide.client, wideBase);
        expect(JSON.stringify(out)).not.toContain('invalid_arguments');
        expect(wide.writes.map((w) => w.path)).toContain(LINKS);
    });

    it('[AC-2.4] an unregistered slug is refused in words listing the registered slugs; nothing is written', async () => {
        const { client, writes } = fakeWriteClient({ [REPOS]: repos }, {});
        const out = refusalOf(await linkAutomation.run(client, { ...base, repo: 'in-playwright-mock' }));
        expect(out.reason).toBe('invalid_arguments');
        expect(out.text).toContain('not a registered automation repository');
        expect(out.text).toContain('example-playwright');
        expect(writes).toHaveLength(0);
    });

    it('[AC-2.6] exactly one case selector: none or two is refused before any request', async () => {
        const { client, reads } = fakeWriteClient({}, {});
        const none = refusalOf(await linkAutomation.run(client, { projectId: 'p1', repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }));
        const two = refusalOf(await linkAutomation.run(client, { ...base, key: 'IFC-1' }));
        expect(none.text).toContain('exactly one of testCaseId, key or sourceId');
        expect(two.text).toContain('exactly one of testCaseId, key or sourceId');
        expect(reads).toHaveLength(0);
    });

    it('[AC-2.6] a case named by its sourceId is found first', async () => {
        const { client } = fakeWriteClient(
            {
                [REPOS]: repos,
                [`${P}/test-cases`]: ok({ data: [{ id: 'tc-1', labels: ['source:TC-ACH-001'], isDeleted: false }], total: 1 }),
                [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }),
                [LINKS]: ok({ data: [link()] }),
            },
            {}
        );
        const out = parse<Linked>(await linkAutomation.run(client, { projectId: 'p1', sourceId: 'TC-ACH-001', repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }));
        expect(out.alreadyLinked).toBe(true);
    });

    it('[AC-8.1][AC-2.5] QC-Link\'s refusal of the link (a Viewer, a 422) is shown as received, and says nothing was changed', async () => {
        const { client } = fakeWriteClient(
            { [REPOS]: repos, [`${P}/test-cases/tc-1`]: ok({ data: caseRow() }), [LINKS]: ok({ data: [] }) },
            { [`POST ${LINKS}`]: refused(403) }
        );
        const out = refusalOf(await linkAutomation.run(client, base));
        expect(out.reason).toBe('refused');
        expect(out.text).toContain('Nothing was changed');
    });

    it('[FR-7] the result warns, and only warns, when the case is not_automated but now has a link', async () => {
        const { client, writes } = fakeWriteClient(
            { [REPOS]: repos, [`${P}/test-cases/tc-1`]: ok({ data: caseRow({ automationStatus: 'not_automated' }) }), [LINKS]: ok({ data: [] }) },
            { [`POST ${LINKS}`]: ok({ data: link({ verificationState: 'unverified' }) }) }
        );
        const out = parse<Linked>(await linkAutomation.run(client, base));
        expect(out.warnings.map((w) => w.code)).toEqual(['link_on_not_automated']);
        expect(writes.every((w) => w.method === 'POST' && w.path === LINKS)).toBe(true);
    });

    it('[AC-8.2] an older QC-Link (404 on the repository list) says so, and nothing is attempted', async () => {
        const { client, writes } = fakeWriteClient({ [REPOS]: refused(404) }, {});
        expect(refusalOf(await linkAutomation.run(client, base)).text).toContain('does not offer automation links');
        expect(writes).toHaveLength(0);
    });

    it('[NFR-3] the description says what it changes in its first words, and never mentions a credential', () => {
        expect(linkAutomation.description.startsWith('CHANGES QC-LINK:')).toBe(true);
        expect(linkAutomation.description).not.toMatch(/token|password|secret/i);
    });
});

import { unlinkAutomation } from './automationLinks.js';

const CASE_UUID = '5a1c2f3e-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const LINK_UUID = 'd6f55468-973f-4fea-8b48-0e801d968769';
const ULINKS = `${P}/test-cases/${CASE_UUID}/automation-links`;
const ulink = (over: Record<string, unknown> = {}): Record<string, unknown> => link({ id: LINK_UUID, testCaseId: CASE_UUID, ...over });
const ubase = { projectId: 'p1', testCaseId: CASE_UUID, repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' };

interface Unlinked {
    unlinked: boolean;
    noSuchLink?: boolean;
    link?: Record<string, unknown>;
    remainingLinks: number;
    warnings: Array<{ code: string }>;
    note?: string;
    next?: string;
}

describe('[FR-3] unlink_automation', () => {
    it('[AC-3.1] removes exactly the named link; the case, its status and its other links are untouched', async () => {
        const { client, writes } = fakeWriteClient(
            {
                [`${P}/test-cases/${CASE_UUID}`]: ok({ data: caseRow({ id: CASE_UUID }) }),
                [ULINKS]: ok({ data: [ulink(), ulink({ id: '11111111-2222-4333-8444-555555555555', caseId: 'TC-PO-EXP-0016' })] }),
            },
            { [`DELETE ${ULINKS}/${LINK_UUID}`]: ok({ success: true, data: null }) }
        );
        const out = parse<Unlinked>(await unlinkAutomation.run(client, ubase));
        expect(out.unlinked).toBe(true);
        expect(out.link).toEqual(expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }));
        expect(out.remainingLinks).toBe(1);
        expect(writes).toEqual([{ method: 'DELETE', path: `${ULINKS}/${LINK_UUID}`, body: undefined }]);
    });

    it('[AC-3.2] a link that is not there removes nothing and says so — not an error', async () => {
        const { client, writes } = fakeWriteClient({ [`${P}/test-cases/${CASE_UUID}`]: ok({ data: caseRow({ id: CASE_UUID }) }), [ULINKS]: ok({ data: [] }) }, {});
        const out = parse<Unlinked>(await unlinkAutomation.run(client, ubase));
        expect(out.unlinked).toBe(false);
        expect(out.noSuchLink).toBe(true);
        expect(out.note).toContain('has no link to example-playwright / TC-PO-EXP-0015');
        expect(writes).toHaveLength(0);
    });

    it('[AC-3.4] removing the last link does not change automationStatus; the answer only warns', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${P}/test-cases/${CASE_UUID}`]: ok({ data: caseRow({ id: CASE_UUID, automationStatus: 'automated' }) }), [ULINKS]: ok({ data: [ulink()] }) },
            { [`DELETE ${ULINKS}/${LINK_UUID}`]: ok({ data: null }) }
        );
        const out = parse<Unlinked>(await unlinkAutomation.run(client, ubase));
        expect(out.remainingLinks).toBe(0);
        expect(out.warnings.map((w) => w.code)).toEqual(['automated_without_link']);
        expect(out.next).toContain('automationStatus were not changed');
        expect(writes.map((w) => w.method)).toEqual(['DELETE']);
    });

    it('[AC-8.1] QC-Link\'s refusal (a Viewer, a 404) is shown as received, and says nothing was changed', async () => {
        const { client } = fakeWriteClient(
            { [`${P}/test-cases/${CASE_UUID}`]: ok({ data: caseRow({ id: CASE_UUID }) }), [ULINKS]: ok({ data: [ulink()] }) },
            { [`DELETE ${ULINKS}/${LINK_UUID}`]: refused(403) }
        );
        const out = refusalOf(await unlinkAutomation.run(client, ubase));
        expect(out.reason).toBe('refused');
        expect(out.text).toContain('Nothing was changed');
    });

    it('exactly one case selector, and a link is named by repository and id: otherwise refused before any request', async () => {
        const { client, reads } = fakeWriteClient({}, {});
        expect(refusalOf(await unlinkAutomation.run(client, { projectId: 'p1', repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' })).text).toContain('exactly one of testCaseId, key or sourceId');
        expect(unlinkAutomation.schema.safeParse({ ...ubase, caseId: undefined }).success).toBe(false);
        expect(reads).toHaveLength(0);
    });

    it('[NFR-3] it says what it changes first and that it removes one link only — never a case, repository or run', () => {
        expect(unlinkAutomation.description.startsWith('CHANGES QC-LINK:')).toBe(true);
        expect(unlinkAutomation.description).toContain('ONE automation link');
        expect(unlinkAutomation.description).toContain('never removes a test case');
        expect(Object.keys(unlinkAutomation.schema.shape).sort()).toEqual(['caseId', 'key', 'projectId', 'repo', 'sourceId', 'testCaseId']);
    });
});

import { verifyAutomationLinks } from './automationLinks.js';

const VERIFY = `${P}/automation/links/verify`;
interface Verified {
    verified: boolean;
    repositoriesRead: number;
    linksChecked: number;
    valid: number;
    stale: number;
    notChecked: number;
    failures: Array<{ repo: string; reason: string }>;
    staleLinks: Array<{ caseKey?: string; repo: string; caseId: string; staleReason: string | null; supersededBy: string | null }>;
    staleRemaining?: number;
    note: string;
}
const outcome = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    repositoriesRead: 1,
    linksChecked: 1,
    valid: 1,
    stale: 0,
    skipped: 0,
    failures: [],
    verifiedAt: '2026-11-11T09:50:54.953Z',
    ...over,
});

describe('[FR-5] verify_automation_links', () => {
    it('[AC-5.1] reports QC-Link\'s own figures, unaltered', async () => {
        const { client, writes } = fakeWriteClient({ [`${P}/automation/links`]: ok({ data: [link()] }) }, { [`POST ${VERIFY}`]: ok({ success: true, data: outcome() }) });
        const out = parse<Verified>(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out).toEqual(expect.objectContaining({ verified: true, repositoriesRead: 1, linksChecked: 1, valid: 1, stale: 0, notChecked: 0, failures: [], staleLinks: [] }));
        expect(writes).toEqual([{ method: 'POST', path: VERIFY, body: {} }]);
    });

    it('[AC-5.2] an unreadable repository is reported as not checked with QC-Link\'s reason, and says no link state changed', async () => {
        const reason = 'Could not read the case corpus for example-org/example-playwright: the GitHub App is not installed on its owner and no access token is set for it';
        const { client } = fakeWriteClient(
            { [`${P}/automation/links`]: ok({ data: [link({ verificationState: 'unverified', resolvedPath: null, lastVerifiedAt: null })] }) },
            { [`POST ${VERIFY}`]: ok({ data: outcome({ repositoriesRead: 0, linksChecked: 0, valid: 0, skipped: 1, failures: [{ repositoryId: 'r-1', slug: 'example-playwright', reason }] }) }) }
        );
        const out = parse<Verified>(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.notChecked).toBe(1);
        expect(out.failures).toEqual([{ repo: 'example-playwright', reason }]);
        expect(out.note).toContain('not checked');
        expect(out.note).toContain('no link state was changed');
        expect(out.note).not.toContain('are up to date');
    });

    it('[AC-5.5] stale links are listed by case key and automation id with their reason and successor', async () => {
        const { client } = fakeWriteClient(
            {
                [`${P}/automation/links`]: ok({
                    data: [
                        link({ id: 'l-1' }),
                        link({ id: 'l-2', testCaseId: 'tc-2', caseId: 'TC-PO-EXP-0099', verificationState: 'stale', staleReason: 'superseded', supersededBy: 'TC-PO-EXP-0100' }),
                    ],
                }),
                [`${P}/test-cases/tc-2`]: ok({ data: caseRow({ id: 'tc-2', key: 'IFC-2' }) }),
            },
            { [`POST ${VERIFY}`]: ok({ data: outcome({ linksChecked: 2, valid: 1, stale: 1 }) }) }
        );
        const out = parse<Verified>(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.stale).toBe(1);
        expect(out.staleLinks).toEqual([expect.objectContaining({ caseKey: 'IFC-2', repo: 'example-playwright', caseId: 'TC-PO-EXP-0099', staleReason: 'superseded', supersededBy: 'TC-PO-EXP-0100' })]);
    });

    it('[AC-5.5] the stale list is bounded at 20 and says how many more', async () => {
        const stale = Array.from({ length: 25 }, (_, i) => link({ id: `l-${i}`, testCaseId: `tc-${i}`, caseId: `TC-A-${String(i).padStart(4, '0')}`, verificationState: 'stale', staleReason: 'id_absent' }));
        const cases = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`${P}/test-cases/tc-${i}`, ok({ data: caseRow({ id: `tc-${i}`, key: `IFC-${i}` }) })]));
        const { client } = fakeWriteClient({ [`${P}/automation/links`]: ok({ data: stale }), ...cases }, { [`POST ${VERIFY}`]: ok({ data: outcome({ linksChecked: 25, valid: 0, stale: 25 }) }) });
        const out = parse<Verified>(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.staleLinks).toHaveLength(20);
        expect(out.staleRemaining).toBe(5);
    });

    it('a failed read of the links afterwards does not lose the verification figures', async () => {
        const { client } = fakeWriteClient({ [`${P}/automation/links`]: refused(500) }, { [`POST ${VERIFY}`]: ok({ data: outcome({ valid: 0, stale: 1 }) }) });
        const out = parse<Verified>(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.linksChecked).toBe(1);
        expect(out.note).toContain('could not be read');
    });

    it('[AC-5.4][AC-8.1] QC-Link\'s refusal (a Viewer) is shown as received, and says nothing was changed', async () => {
        const { client } = fakeWriteClient({}, { [`POST ${VERIFY}`]: refused(403) });
        const out = refusalOf(await verifyAutomationLinks.run(client, { projectId: 'p1' }));
        expect(out.reason).toBe('refused');
        expect(out.text).toContain('Nothing was changed');
    });

    it('[AC-8.2] a 404 says the project is unknown or this QC-Link does not offer automation links', async () => {
        const { client } = fakeWriteClient({}, { [`POST ${VERIFY}`]: refused(404) });
        expect(refusalOf(await verifyAutomationLinks.run(client, { projectId: 'p1' })).text).toContain('does not offer automation links');
    });

    it('[AC-5.3][NFR-3] it is a write tool, says it changes QC-Link first, and takes only a project', () => {
        expect(verifyAutomationLinks.description.startsWith('CHANGES QC-LINK:')).toBe(true);
        expect(verifyAutomationLinks.description).toContain('read-write');
        expect(Object.keys(verifyAutomationLinks.schema.shape)).toEqual(['projectId']);
    });
});
