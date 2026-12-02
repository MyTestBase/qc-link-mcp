import { describe, it, expect } from 'vitest';
import {
    AUTOMATION_CASE_ID_PATTERN,
    caseIdProblem,
    checkLinkInputs,
    applyLinks,
    ensureLinks,
    loadRepositories,
    planLinks,
    registeredSlugs,
    statusWarnings,
    toLinkView,
    type LinkView,
} from './automationSupport.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { fakeClient, ok, refused, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 136 — the shared automation-link rules. Shapes mirror `qc-link-backend`'s
 * `AutomationLinkService.toView` (a link row) and `AutomationRepositoryService.list` (`{ slug, … }`).
 */
const REPOS = '/projects/p1/automation/repositories';
const LINKS = '/projects/p1/test-cases/tc-1/automation-links';

const rawLink = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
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
const view = (over: Record<string, unknown> = {}): LinkView => toLinkView(rawLink(over));

describe('[FR-2] T-3: the automation case id rule', () => {
    it.each(['TC-PO-EXP-0015', 'TC-ADM-0001', 'TC-PO-LV3-BIL-API-0600', 'TC-TEN-SET-0010'])('accepts %s', (id) => {
        expect(AUTOMATION_CASE_ID_PATTERN.test(id)).toBe(true);
        expect(caseIdProblem(id)).toBeUndefined();
    });

    it.each(['TC-FIN-PLACEPAY-030', 'TC-po-exp-0012', 'TC-PO-EXP-00150', 'PO-EXP-0015', 'TC--0015', 'TC-PO-EXP-0015 ', 'TC-PO_EXP-0015'])(
        '[AC-2.3] refuses %j, quoting the rule and an example, and never repairs it',
        (id) => {
            const problem = caseIdProblem(id) as string;
            expect(problem).toContain('TC-<AREA>-NNNN');
            expect(problem).toContain('exactly four digits');
            expect(problem).toContain('TC-PO-EXP-0015');
            expect(problem).toContain(JSON.stringify(id).slice(1, -1));
        }
    );
});

describe('[FR-1][FR-2] feature 137: the wider rule on contract 2.27, the four-digit rule below it', () => {
    it.each(['MC-AT-07', 'AEA-01', 'TC-EXP-0076a', 'TC-POA-SET-0003B', 'TC-FIN-PLACEPAY-030', 'TC-PO-LV3-BIL-API-0010', 'TC-PO-APP-TU3-API-0001', 'TC-PERF-PO-PROP-0001', 'TC-PO-EXP-0015'])(
        '[FR-1] AC-1.1/1.2 accepts %s on 2.27',
        (id) => expect(caseIdProblem(id, true)).toBeUndefined()
    );

    it.each(['TC-po-exp-0012', 'TC-PO-EXP-00121', 'TC-PO-EXP-1', 'PO', '0012', 'TC-PO-EXP-0015 '])('[FR-1] AC-1.2 refuses %j on 2.27', (id) => {
        const problem = caseIdProblem(id, true) as string;
        expect(problem).toContain('two-to-four-digit number');
        expect(problem).toContain('MC-AT-07');
    });

    it('[FR-2] AC-2.1 on an older or unreadable QC-Link a wider id is refused naming contract 2.27', () => {
        const problem = caseIdProblem('MC-AT-07') as string;
        expect(problem).toContain('2.27');
        expect(problem).toContain('exactly four digits');
    });

    it('[FR-2] AC-2.2 / NFR-1 every four-digit id accepted before is accepted on both', () => {
        for (const id of ['TC-PO-EXP-0015', 'TC-ADM-0001', 'TC-PO-LV3-BIL-API-0600']) {
            expect(caseIdProblem(id, false)).toBeUndefined();
            expect(caseIdProblem(id, true)).toBeUndefined();
        }
    });

    it('[FR-1] AC-1.3 planLinks applies the rule per link: a wide id is planned on 2.27 and reported refused below it', () => {
        const registered = { ok: true as const, slugs: ['in-playwright-mock'] };
        const link = [{ repo: 'in-playwright-mock', caseId: 'MC-AT-07' }];
        expect(planLinks(link, registered, true).valid).toHaveLength(1);
        const old = planLinks(link, registered, false);
        expect(old.valid).toHaveLength(0);
        expect(old.rejected[0]?.reason).toContain('2.27');
    });
});

describe('[FR-1] toLinkView', () => {
    it('keeps what QC-Link holds and nothing else', () => {
        expect(view()).toEqual({
            id: 'l-1',
            testCaseId: 'tc-1',
            repo: 'example-playwright',
            caseId: 'TC-PO-EXP-0015',
            verificationState: 'valid',
            staleReason: null,
            supersededBy: null,
            resolvedPath: 'docs/manual-test-cases/propertyOwner/expenses.md',
            lastVerifiedAt: '2026-11-11T09:50:54.953Z',
        });
    });

    it('[AC-1.4] a never-verified link reads unverified, with no time', () => {
        const v = view({ verificationState: 'unverified', resolvedPath: null, lastVerifiedAt: null });
        expect(v.verificationState).toBe('unverified');
        expect(v.lastVerifiedAt).toBeNull();
    });
});

describe('[FR-2] loadRepositories', () => {
    it('returns the registered slugs', async () => {
        const { client } = fakeClient({ [REPOS]: ok({ success: true, data: [{ id: 'r-1', slug: 'example-playwright' }, { id: 'r-2', slug: 'other' }] }) });
        const out = await loadRepositories(client, 'p1');
        expect(out).toEqual({ ok: true, slugs: ['example-playwright', 'other'] });
    });

    it('[AC-8.2] a 404 says the project is unknown or this QC-Link does not offer automation links, and nothing was attempted', async () => {
        const { client } = fakeClient({ [REPOS]: refused(404) });
        const out = await loadRepositories(client, 'p1');
        expect(out.ok).toBe(false);
        if (out.ok) return;
        const text = refusalOf(out.output).text;
        expect(text).toContain('does not offer automation links');
        expect(text).toContain('Nothing was changed');
    });

    it('[AC-8.1] any other refusal is shown as received', async () => {
        const { client } = fakeClient({ [REPOS]: refused(403) });
        const out = await loadRepositories(client, 'p1');
        expect(out.ok).toBe(false);
        if (out.ok) return;
        expect(refusalOf(out.output).reason).toBe('refused');
    });
});

describe('[FR-6] checkLinkInputs: the whole payload, before anything is written', () => {
    const slugs = ['example-playwright'];

    it('[AC-6.3] splits valid links from rejected ones, each rejected with its reason', () => {
        const checked = checkLinkInputs(
            [
                { repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' },
                { repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' },
                { repo: 'in-playwright-mock', caseId: 'TC-EXP-0020' },
            ],
            slugs
        );
        expect(checked.valid).toEqual([{ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }]);
        expect(checked.rejected).toHaveLength(2);
        expect(checked.rejected[0]).toEqual(expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030', outcome: 'not_linked' }));
        expect(checked.rejected[0]?.reason).toContain('exactly four digits');
        expect(checked.rejected[1]?.reason).toContain('not a registered automation repository');
        expect(checked.rejected[1]?.reason).toContain('example-playwright');
    });

    it('[AC-2.4] an unregistered slug lists the registered ones; an empty registry says so', () => {
        expect(checkLinkInputs([{ repo: 'x', caseId: 'TC-A-0001' }], []).rejected[0]?.reason).toContain('No automation repository is registered');
    });

    it('the same link named twice is made once', () => {
        const checked = checkLinkInputs(
            [
                { repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' },
                { repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' },
            ],
            slugs
        );
        expect(checked.valid).toHaveLength(1);
    });
});

describe('[FR-2][FR-6] ensureLinks', () => {
    const want = { repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' };

    it('[AC-2.1] creates a missing link with the slug and the id, and reports it linked', async () => {
        const { client, writes } = fakeWriteClient({}, { [`POST ${LINKS}`]: ok({ success: true, data: rawLink({ verificationState: 'unverified' }) }) });
        const out = await ensureLinks(client, 'p1', 'tc-1', [want], []);
        expect(out.outcomes).toEqual([expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', outcome: 'linked', linkId: 'l-1' })]);
        expect(writes).toEqual([{ method: 'POST', path: LINKS, body: { repositorySlug: 'example-playwright', caseId: 'TC-PO-EXP-0015' } }]);
        expect(out.links.map((l) => l.caseId)).toEqual(['TC-PO-EXP-0015']);
    });

    it('[AC-2.2][AC-6.6] a link already there is unchanged and nothing is sent', async () => {
        const { client, writes } = fakeWriteClient({}, {});
        const out = await ensureLinks(client, 'p1', 'tc-1', [want], [view()]);
        expect(out.outcomes).toEqual([expect.objectContaining({ outcome: 'unchanged', linkId: 'l-1' })]);
        expect(writes).toHaveLength(0);
    });

    it('[T-4][AC-6.2] a refusal is reported on the link and does not throw; the next link is still tried', async () => {
        const { client, writes } = fakeWriteClient(
            {},
            {
                [`POST ${LINKS}`]: refused(422, 'AUTOMATION_REPOSITORY_NOT_REGISTERED'),
            }
        );
        const out = await ensureLinks(client, 'p1', 'tc-1', [want, { repo: 'example-playwright', caseId: 'TC-PO-EXP-0016' }], []);
        expect(out.outcomes.map((o) => o.outcome)).toEqual(['not_linked', 'not_linked']);
        expect(out.outcomes[0]?.reason).toBeTruthy();
        expect(out.outcomes[0]?.failure?.kind).toBe('invalid_request');
        expect(writes).toHaveLength(2);
    });

    it('a 409 from QC-Link (the link appeared in between) is reported unchanged, not as a failure', async () => {
        const { client } = fakeWriteClient({}, { [`POST ${LINKS}`]: { ok: false, failure: { kind: 'conflict', status: 409, message: 'example-playwright / TC-PO-EXP-0015 is already linked to this test case.' } } });
        const out = await ensureLinks(client, 'p1', 'tc-1', [want], []);
        expect(out.outcomes[0]?.outcome).toBe('unchanged');
    });

    it('[AC-6.4] never removes: a link the case has and the call did not name is kept in the result', async () => {
        const { client, writes } = fakeWriteClient({}, { [`POST ${LINKS}`]: ok({ data: rawLink({ id: 'l-2', caseId: 'TC-PO-EXP-0016', verificationState: 'unverified' }) }) });
        const out = await ensureLinks(client, 'p1', 'tc-1', [{ repo: 'example-playwright', caseId: 'TC-PO-EXP-0016' }], [view()]);
        expect(out.links.map((l) => l.caseId).sort()).toEqual(['TC-PO-EXP-0015', 'TC-PO-EXP-0016']);
        expect(writes.every((w) => w.method === 'POST')).toBe(true);
    });
});

describe('[FR-7] statusWarnings: warn only', () => {
    const stale = view({ verificationState: 'stale', staleReason: 'id_absent', resolvedPath: null });
    const superseded = view({ id: 'l-2', caseId: 'TC-PO-EXP-0099', verificationState: 'stale', staleReason: 'superseded', supersededBy: 'TC-PO-EXP-0100' });

    it.each(['automated', 'partially_automated'])('[AC-7.1] %s with no link warns automated_without_link', (status) => {
        expect(statusWarnings(status, []).map((w) => w.code)).toEqual(['automated_without_link']);
    });

    it('[AC-7.2] a link on not_automated warns link_on_not_automated', () => {
        expect(statusWarnings('not_automated', [view()]).map((w) => w.code)).toEqual(['link_on_not_automated']);
    });

    it('[AC-7.3] a stale link warns stale_link with its reason and, when superseded, the successor', () => {
        const warnings = statusWarnings('automated', [stale, superseded]);
        expect(warnings.map((w) => w.code)).toEqual(['stale_link', 'stale_link']);
        expect(warnings[0]?.message).toContain('id_absent');
        expect(warnings[1]?.message).toContain('TC-PO-EXP-0100');
    });

    it.each(['manual_only', 'on_hold', 'blocked', 'not_automated'])('[AC-7.7] %s with no link carries no warning', (status) => {
        expect(statusWarnings(status, [])).toEqual([]);
    });

    it('a valid link on an automated case is quiet; an unknown status gives no status warning', () => {
        expect(statusWarnings('automated', [view()])).toEqual([]);
        expect(statusWarnings(undefined, [])).toEqual([]);
    });
});

describe('[FR-6] registeredSlugs / planLinks / applyLinks: the whole payload is planned before any case is written', () => {
    const want = { repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' };

    it('[AC-6.3] registeredSlugs answers the slugs, or why they could not be read — never throws, never refuses the case', async () => {
        const good = fakeClient({ [REPOS]: ok({ data: [{ slug: 'example-playwright' }] }) });
        expect(await registeredSlugs(good.client, 'p1')).toEqual({ ok: true, slugs: ['example-playwright'] });
        const bad = fakeClient({ [REPOS]: refused(403) });
        const out = await registeredSlugs(bad.client, 'p1');
        expect(out.ok).toBe(false);
        if (!out.ok) expect(out.reason).toContain('could not be read');
    });

    it('[AC-6.3] planLinks keeps the caller\'s order and rejects each bad link with its own reason', () => {
        const plan = planLinks([want, { repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' }, { repo: 'nope', caseId: 'TC-A-0001' }], { ok: true, slugs: ['example-playwright'] });
        expect(plan.valid).toEqual([want]);
        expect(plan.rejected.map((r) => r.caseId)).toEqual(['TC-FIN-PLACEPAY-030', 'TC-A-0001']);
    });

    it('[AC-6.2] when the registered list could not be read, every id that passes the rule is rejected with that reason — the id rule still reports its own', () => {
        const plan = planLinks([want, { repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' }], { ok: false, reason: 'the repositories could not be read: refused' });
        expect(plan.valid).toEqual([]);
        expect(plan.rejected.find((r) => r.caseId === 'TC-PO-EXP-0015')?.reason).toContain('could not be read');
        expect(plan.rejected.find((r) => r.caseId === 'TC-FIN-PLACEPAY-030')?.reason).toContain('exactly four digits');
    });

    it('[AC-6.4] applyLinks on a new case reads nothing, writes one POST per valid link, and returns the outcomes in the caller\'s order', async () => {
        const plan = planLinks([{ repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' }, want], { ok: true, slugs: ['example-playwright'] });
        const { client, reads, writes } = fakeWriteClient({}, { [`POST ${LINKS}`]: ok({ data: rawLink({ verificationState: 'unverified' }) }) });
        const out = await applyLinks(client, 'p1', 'tc-1', plan, []);
        expect(out.outcomes.map((o) => o.outcome)).toEqual(['not_linked', 'linked']);
        expect(reads).toHaveLength(0);
        expect(writes).toHaveLength(1);
        expect(out.links.map((l) => l.caseId)).toEqual(['TC-PO-EXP-0015']);
    });

    it('[AC-6.6] applyLinks on an existing case reads its links once and reports a link that is there as unchanged', async () => {
        const plan = planLinks([want], { ok: true, slugs: ['example-playwright'] });
        const { client, reads, writes } = fakeWriteClient({ [LINKS]: ok({ data: [rawLink()] }) }, {});
        const out = await applyLinks(client, 'p1', 'tc-1', plan, undefined);
        expect(out.outcomes.map((o) => o.outcome)).toEqual(['unchanged']);
        expect(reads).toHaveLength(1);
        expect(writes).toHaveLength(0);
    });

    it('[T-4] applyLinks on an existing case whose links cannot be read reports its valid links as not linked, and never throws', async () => {
        const plan = planLinks([want], { ok: true, slugs: ['example-playwright'] });
        const { client, writes } = fakeWriteClient({ [LINKS]: refused(404) }, {});
        const out = await applyLinks(client, 'p1', 'tc-1', plan, undefined);
        expect(out.outcomes[0]?.outcome).toBe('not_linked');
        expect(writes).toHaveLength(0);
    });
});
