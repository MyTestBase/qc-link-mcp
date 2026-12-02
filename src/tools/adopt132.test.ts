import { describe, it, expect } from 'vitest';
import { linkTestCaseIssues, linkTestCaseRequirements } from './caseLinks.js';
import { updateTestCase } from './testCaseWrites.js';
import { syncTestCases } from './syncTestCases.js';
import { getTestCase } from './testCases.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 134 — what backend 132 (API contract 2.23) gave: link results, `customPropertiesPatch`,
 * a case's own `issues` and the `testCaseId` issue filter. Shapes are those of the backend:
 * `POST …/link-requirements` answers `{ message, linked, skipped:[{id,reason}] }`; the issue link answers
 * `{ success, message, data, linked, skipped }`; the case read carries `issues:[{id, issueNumber, title, status:{name,category}}]`.
 */
const CASE = '/projects/p1/test-cases/tc-1';
const REQS = '/projects/p1/requirements';
const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const I1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const caseRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'tc-1', key: 'K-1', title: 'Case', requirements: [], currentVersionNumber: 3, ...over });
const reqRows = ok({ data: [{ id: R1, requirementNumber: 1, title: 'Lease editing' }, { id: R2, requirementNumber: 2, title: 'Ledger totals' }], meta: { total: 2 } });
const project = ok({ id: 'p1', key: 'W131' });
const FIELDS = '/projects/p1/custom-fields';
const defs = ok([
    { fieldKey: 'persona', fieldName: 'Persona', fieldType: 'select', options: ['Landlord', 'Tenant'], isActive: true },
    { fieldKey: 'module', fieldName: 'Module', fieldType: 'text', isActive: true },
]);

describe('[FR-1] AC-1.1..1.5: link results on contract 2.23', () => {
    it('[FR-1] AC-1.1 / AC-1.2: reads linked and skipped from the answer, with reasons in words, and makes no read after the write', async () => {
        const fake = fakeWriteClient(
            { [CASE]: ok(caseRow()), [REQS]: reqRows },
            { [`POST ${CASE}/link-requirements`]: ok({ message: 'ok', linked: [R1], skipped: [{ id: R2, reason: 'other_project' }] }) },
            '2.23'
        );

        const out = parse<{ changed: number; skipped: Array<{ id: string; reason: string; why: string }>; covers?: unknown }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1, R2] })
        );

        expect(out.changed).toBe(1);
        expect(out.skipped).toEqual([{ id: R2, requirement: 'Ledger totals', reason: 'other_project', why: 'it belongs to another project' }]);
        expect(out.covers).toBeUndefined();
        // one read of the case before, none after
        expect(fake.reads.filter((r) => r.path === CASE)).toHaveLength(1);
        expect(fake.writes[0]?.body).toEqual({ requirementIds: [R1, R2] });
    });

    it('[FR-1] AC-1.2: already_linked and not_linked are "already so"; an unrecognised reason is shown as received', async () => {
        const fake = fakeWriteClient(
            { [CASE]: ok(caseRow()), [REQS]: reqRows },
            { [`POST ${CASE}/unlink-requirements`]: ok({ unlinked: [], skipped: [{ id: R1, reason: 'not_linked' }, { id: R2, reason: 'quarantined' }] }) },
            '2.23'
        );

        const out = parse<{ changed: number; note: string; alreadySo: string[]; skipped: Array<{ reason: string; why: string }> }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'drop', requirements: [R1, R2] })
        );

        expect(out.changed).toBe(0);
        expect(out.note).toBe('Nothing was unlinked.');
        expect(out.alreadySo).toEqual(['Lease editing']);
        expect(out.skipped).toEqual([expect.objectContaining({ reason: 'quarantined', why: 'quarantined' })]);
    });

    it('[FR-1] AC-1.3: the local checks still run first: an unknown key is named and not sent', async () => {
        const fake = fakeWriteClient(
            { [CASE]: ok(caseRow()), [REQS]: reqRows, '/projects/p1': project },
            { [`POST ${CASE}/link-requirements`]: ok({ linked: [R1], skipped: [] }) },
            '2.23'
        );

        const out = parse<{ notFound: string[] }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: ['W131-R1', 'W131-R99'] })
        );

        expect(out.notFound).toEqual(['W131-R99']);
        expect(fake.writes[0]?.body).toEqual({ requirementIds: [R1] });
    });

    it('[FR-1] AC-1.4: a refused link is shown as received and sent once', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow()), [REQS]: reqRows }, { [`POST ${CASE}/link-requirements`]: refused(403) }, '2.23');

        const text = refusalOf(await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] })).text;

        expect(text).toContain('Reason: refused');
        expect(fake.writes).toHaveLength(1);
    });

    it('[FR-1] AC-1.5: below 2.23 the answer is still read back from the case', async () => {
        const fake = fakeWriteClient(
            { [CASE]: ok(caseRow()), [REQS]: reqRows },
            { [`POST ${CASE}/link-requirements`]: ok({ message: 'ok' }) },
            '2.22'
        );

        parse(await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] }));

        expect(fake.reads.filter((r) => r.path === CASE)).toHaveLength(2);
    });

    it('[FR-1] the issue link reads linked/skipped from its answer, does not re-read the issue, and lists the case\'s issues by testCaseId', async () => {
        const fake = fakeWriteClient(
            {
                [CASE]: ok(caseRow()),
                [`/issues/${I1}`]: ok({ data: { id: I1, projectId: 'p1', testCases: [] } }),
                '/issues': ok({ data: [{ id: I1, issueNumber: 3, title: 'Save fails', status: { name: 'Open', category: 'new' } }], meta: { total: 1 } }),
            },
            { [`POST /issues/${I1}/test-cases/link`]: ok({ success: true, data: {}, linked: ['tc-1'], skipped: [] }) },
            '2.23'
        );

        const out = parse<{ changed: string[]; linkedIssues: Array<{ id: string }> }>(
            await linkTestCaseIssues.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] })
        );

        expect(out.changed).toEqual([I1]);
        expect(out.linkedIssues.map((i) => i.id)).toEqual([I1]);
        expect(fake.reads.filter((r) => r.path === `/issues/${I1}`)).toHaveLength(1);
        expect(fake.reads.find((r) => r.path === '/issues')?.query).toMatchObject({ projectId: 'p1', testCaseId: 'tc-1' });
    });

    it('[FR-1] the issue link reports an already linked case and a skipped one with the reason', async () => {
        const fake = fakeWriteClient(
            { [CASE]: ok(caseRow()), [`/issues/${I1}`]: ok({ data: { id: I1, projectId: 'p1', testCases: [] } }), '/issues': ok({ data: [], meta: { total: 0 } }) },
            { [`POST /issues/${I1}/test-cases/link`]: ok({ data: {}, linked: [], skipped: [{ id: 'tc-1', reason: 'already_linked' }] }) },
            '2.23'
        );

        const out = parse<{ changed: string[]; alreadySo: string[] }>(await linkTestCaseIssues.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] }));

        expect(out.changed).toEqual([]);
        expect(out.alreadySo).toEqual([I1]);

        const other = fakeWriteClient(
            { [CASE]: ok(caseRow()), [`/issues/${I1}`]: ok({ data: { id: I1, projectId: 'p1', testCases: [] } }), '/issues': ok({ data: [], meta: { total: 0 } }) },
            { [`POST /issues/${I1}/test-cases/link`]: ok({ data: {}, linked: [], skipped: [{ id: 'tc-1', reason: 'deleted' }] }) },
            '2.23'
        );
        const skipped = parse<{ skipped: Array<{ reason: string; why: string }> }>(await linkTestCaseIssues.run(other.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] }));
        expect(skipped.skipped).toEqual([expect.objectContaining({ reason: 'deleted', why: 'it has been deleted' })]);
    });
});

describe('[FR-2] AC-2.1..2.5: customPropertiesPatch on contract 2.23', () => {
    const wired = (contract: string, stored: Record<string, unknown> | null = { persona: 'Landlord', module: 'Leases' }): ReturnType<typeof fakeWriteClient> =>
        fakeWriteClient({ [CASE]: ok(caseRow({ customProperties: stored })), [FIELDS]: defs }, { [`PUT ${CASE}`]: ok(caseRow({ currentVersionNumber: 4 })) }, contract);

    it('[FR-2] AC-2.1: sends only the differing values as customPropertiesPatch, never customProperties', async () => {
        const fake = wired('2.23');

        const out = parse<{ updated: boolean; changed: string[] }>(
            await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Tenant', module: 'Leases' } })
        );

        expect(fake.writes[0]?.body).toEqual({ customPropertiesPatch: { persona: 'Tenant' }, expectedVersionNumber: 3 });
        expect(out.changed).toEqual(['customProperties']);
    });

    it('[FR-2] AC-2.2: a value that does not fit is refused by field name before anything is sent', async () => {
        const fake = wired('2.23');

        const text = refusalOf(await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Alien' } })).text;

        expect(text).toContain('"Persona" must be one of: Landlord, Tenant');
        expect(fake.writes).toEqual([]);
    });

    it('[FR-2] AC-2.3: values the case already holds send nothing; null on a value it does not hold is no change', async () => {
        const fake = wired('2.23', { persona: 'Landlord' });

        const out = parse<{ updated: boolean }>(await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Landlord', Module: null } }));

        expect(out.updated).toBe(false);
        expect(fake.writes).toEqual([]);
    });

    it('[FR-2] a null clears a value the case holds', async () => {
        const fake = wired('2.23');

        await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Module: null } });

        expect((fake.writes[0]?.body as { customPropertiesPatch: unknown }).customPropertiesPatch).toEqual({ module: null });
    });

    it('[FR-2] AC-2.4: a 400 naming the field is shown as received', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow({ customProperties: {} })), [FIELDS]: defs }, { [`PUT ${CASE}`]: refused(400, 'Unknown custom field: Persona') }, '2.23');

        const text = refusalOf(await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Tenant' } })).text;

        expect(text).toContain('Unknown custom field: Persona');
    });

    it('[FR-2] AC-2.5: below 2.23 the whole merged object is sent as before', async () => {
        const fake = wired('2.22');

        await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Tenant' } });

        expect(fake.writes[0]?.body).toEqual({ customProperties: { persona: 'Tenant', module: 'Leases' }, expectedVersionNumber: 3 });
    });

    it('[FR-2] sync_test_cases on 2.23 (no bulk sync yet) patches by name too', async () => {
        const CASES = '/projects/p1/test-cases';
        const held = { id: 'tc-1', key: 'K-1', title: 'Case', status: 'ready', labels: ['source:A-1'], currentVersionNumber: 2, customProperties: { persona: 'Landlord' }, requirements: [], typedSteps: [] };
        const fake = fakeWriteClient(
            { [CASES]: ok({ data: [held], total: 1 }), [`${CASES}/tc-1`]: ok(held), '/projects/p1/test-folders': ok([]), [FIELDS]: defs },
            { [`PUT ${CASES}/tc-1`]: ok(held) },
            '2.23'
        );

        const out = parse<{ updated: number; results: Array<{ changed?: string[] }> }>(
            await syncTestCases.run(fake.client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'Case', customProperties: { Persona: 'Tenant' } }] })
        );

        expect(out.updated).toBe(1);
        expect(out.results[0]?.changed).toEqual(['customProperties']);
        expect(fake.writes[0]?.body).toMatchObject({ customPropertiesPatch: { persona: 'Tenant' } });
        expect(fake.writes[0]?.body).not.toHaveProperty('customProperties');
    });
});

describe('[FR-3] AC-3.1..3.4: a case\'s issues', () => {
    const base = {
        '/projects/p1/test-folders': ok([]),
        '/projects/p1/custom-fields': ok([]),
    };

    it('[FR-3] AC-3.1 / AC-3.2: on 2.23 get_test_case returns the case\'s own issues, makes no issue read and shows no incomplete note', async () => {
        const { client, calls } = fakeClient(
            {
                ...base,
                '/projects/p1/test-cases/tc-1': ok({ id: 'tc-1', key: 'K-1', title: 'C', issues: [{ id: I1, issueNumber: 7, title: 'Save fails', status: { name: 'Open', category: 'new' } }] }),
            },
            '2.23'
        );

        const out = parse<{ linkedIssues: Array<Record<string, unknown>>; linkedIssuesNote?: string }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(out.linkedIssues).toEqual([{ id: I1, number: 7, title: 'Save fails', status: 'Open', statusCategory: 'new' }]);
        expect(out.linkedIssuesNote).toBeUndefined();
        expect(calls.some((c) => c.path === '/issues')).toBe(false);
    });

    it('[FR-3] AC-3.3: a case on 2.23 that omits issues is read through the narrowed issue list, paged until complete', async () => {
        let page = 0;
        const { client, calls } = fakeClient({ ...base, '/projects/p1/test-cases/tc-1': ok({ id: 'tc-1', key: 'K-1', title: 'C' }) }, '2.23');
        const answer = client.get.bind(client);
        (client as unknown as { get: typeof answer }).get = async (path, query): ReturnType<typeof answer> => {
            if (path !== '/issues') return answer(path, query);
            calls.push({ path, query: query ?? {} });
            page++;
            return ok({ data: [{ id: `i-${page}`, issueNumber: page, title: `I${page}`, status: { name: 'Open', category: 'new' } }], meta: { total: 2 } });
        };

        const out = parse<{ linkedIssues: unknown[] }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(out.linkedIssues).toHaveLength(2);
        expect(calls.filter((c) => c.path === '/issues').map((c) => c.query.testCaseId)).toEqual(['tc-1', 'tc-1']);
    });

    it('[FR-3] AC-3.4: below 2.23 the bounded scan and its note are unchanged', async () => {
        const rows = Array.from({ length: 100 }, (_, n) => ({ id: `i-${n}`, issueNumber: n, title: 'x', testCases: [] }));
        const { client } = fakeClient(
            { ...base, '/projects/p1/test-cases/tc-1': ok({ id: 'tc-1', key: 'K-1', title: 'C' }), '/issues': ok({ data: rows, meta: { total: 900 } }) },
            '2.22'
        );

        const out = parse<{ linkedIssuesNote?: string }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(out.linkedIssuesNote).toContain('may be incomplete');
    });
});
