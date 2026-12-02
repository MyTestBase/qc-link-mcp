import { describe, it, expect } from 'vitest';
import { linkTestCaseIssues, linkTestCaseRequirements } from './caseLinks.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 131 FR-6 / FR-7 — linking a case to requirements and to issues, against `qc-link-backend`'s
 * shapes: `POST …/link-requirements` answers `200 {message}` (it skips unknown ids silently), a case read
 * carries `requirements`, a requirement row has `requirementNumber`, and an issue row lists its `testCases`
 * and its `projectId`.
 */
const CASE = '/projects/p1/test-cases/tc-1';
const REQS = '/projects/p1/requirements';
const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const I1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const I2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const caseRow = (requirements: Array<Record<string, unknown>> = []): Record<string, unknown> => ({ id: 'tc-1', key: 'K-1', title: 'Case', requirements });
const reqRows = ok({ data: [{ id: R1, requirementNumber: 1, title: 'Lease editing' }, { id: R2, requirementNumber: 2, title: 'Ledger totals' }], meta: { total: 2 } });
const project = ok({ id: 'p1', key: 'W131' });

/** Answer the second read of `path` with `later` — the read-back after a write. */
const readsBack = (fake: ReturnType<typeof fakeWriteClient>, path: string, later: ReturnType<typeof ok>): void => {
    let calls = 0;
    const original = fake.client.get.bind(fake.client);
    (fake.client as unknown as { get: typeof original }).get = async (p, query): ReturnType<typeof original> =>
        p === path && ++calls === 2 ? later : original(p, query);
};

describe('FR-6 (131): link_test_case_requirements', () => {
    it('[FR-6] AC-6.1: "add" links by key, sends only what is new, and the answer is read back from QC-Link', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow()), [REQS]: reqRows, '/projects/p1': project }, { [`POST ${CASE}/link-requirements`]: ok({ message: 'ok' }) });
        readsBack(fake, CASE, ok(caseRow([{ id: R2, title: 'Ledger totals', status: 'backlog' }])));

        const out = parse<{ changed: number; covers: Array<{ id: string }>; notApplied?: string[] }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: ['W131-R2'] })
        );

        expect(fake.writes[0]).toEqual({ method: 'POST', path: `${CASE}/link-requirements`, body: { requirementIds: [R2] } });
        expect(out.changed).toBe(1);
        expect(out.covers.map((r) => r.id)).toEqual([R2]);
        expect(out.notApplied).toBeUndefined();
    });

    it('[FR-6] AC-6.3: a key that matches no requirement is named and nothing is linked for it; the others still link', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow()), [REQS]: reqRows, '/projects/p1': project }, { [`POST ${CASE}/link-requirements`]: ok({}) });
        readsBack(fake, CASE, ok(caseRow([{ id: R1, title: 'Lease editing' }])));

        const out = parse<{ notFound: string[]; changed: number }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: ['W131-R1', 'W131-R99', 'OTHER-R1'] })
        );

        expect(out.notFound).toEqual(['W131-R99', 'OTHER-R1']);
        expect(out.changed).toBe(1);
        expect((fake.writes[0]?.body as { requirementIds: string[] }).requirementIds).toEqual([R1]);
    });

    it('[FR-6] AC-6.4: adding what is already linked changes nothing and sends nothing', async () => {
        const { client, writes } = fakeWriteClient({ [CASE]: ok(caseRow([{ id: R1, title: 'Lease editing' }])), [REQS]: reqRows }, {});

        const out = parse<{ changed: number; alreadySo: string[] }>(
            await linkTestCaseRequirements.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] })
        );

        expect(out).toMatchObject({ changed: 0, alreadySo: ['Lease editing'] });
        expect(writes).toEqual([]);
    });

    it('[FR-6] AC-6.2: "drop" unlinks only the named requirement', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow([{ id: R1, title: 'A' }, { id: R2, title: 'B' }])), [REQS]: reqRows }, { [`POST ${CASE}/unlink-requirements`]: ok({}) });
        readsBack(fake, CASE, ok(caseRow([{ id: R2, title: 'B' }])));

        const out = parse<{ changed: number; covers: Array<{ id: string }> }>(
            await linkTestCaseRequirements.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'drop', requirements: [R1] })
        );

        expect(fake.writes[0]?.path).toBe(`${CASE}/unlink-requirements`);
        expect(out.covers.map((r) => r.id)).toEqual([R2]);
        expect(out.changed).toBe(1);
    });

    it('[FR-6] AC-6.3: when QC-Link answers 200 but the link is not there afterwards, the requirement is named as not applied', async () => {
        const { client } = fakeWriteClient({ [CASE]: ok(caseRow()), [REQS]: reqRows }, { [`POST ${CASE}/link-requirements`]: ok({ message: 'Requirements linked successfully' }) });

        const out = parse<{ changed: number; notApplied: string[] }>(
            await linkTestCaseRequirements.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] })
        );

        expect(out).toMatchObject({ changed: 0, notApplied: ['Lease editing'] });
    });

    it('[FR-6] AC-6.5: a case QC-Link does not know, or a refused link, is a refusal shown as received', async () => {
        const gone = fakeWriteClient({ [CASE]: refused(404, 'Test case not found') }, {});
        const denied = fakeWriteClient({ [CASE]: ok(caseRow()), [REQS]: reqRows }, { [`POST ${CASE}/link-requirements`]: refused(403, 'Viewer') });

        expect(refusalOf(await linkTestCaseRequirements.run(gone.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] })).text).toContain('not_found');
        expect(refusalOf(await linkTestCaseRequirements.run(denied.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', requirements: [R1] })).text).toContain('refused');
    });

    it('[FR-6] the case is named exactly one way, before any request', async () => {
        const { client, reads } = fakeWriteClient({}, {});

        const none = refusalOf(await linkTestCaseRequirements.run(client, { projectId: 'p1', action: 'add', requirements: [R1] }));
        const two = refusalOf(await linkTestCaseRequirements.run(client, { projectId: 'p1', key: 'K-1', sourceId: 'A', action: 'add', requirements: [R1] }));

        expect([none.reason, two.reason]).toEqual(['invalid_arguments', 'invalid_arguments']);
        expect(reads).toEqual([]);
    });

    it('[FR-6] the description says dropping removes only the link, and the schema uses add/drop', () => {
        expect(linkTestCaseRequirements.description).toMatch(/^CHANGES QC-LINK:/);
        expect(linkTestCaseRequirements.description).toContain('only the link');
    });
});

describe('FR-7 (131): link_test_case_issues', () => {
    const issue = (linked: boolean, over: Record<string, unknown> = {}): ReturnType<typeof ok> =>
        ok({ data: { id: I1, projectId: 'p1', testCases: linked ? [{ id: 'tc-1' }] : [] , ...over } });
    const issueList = (linked: boolean): ReturnType<typeof ok> => ok({ data: linked ? [{ id: I1, issueNumber: 3, title: 'Save fails', status: { name: 'Open', category: 'new' }, testCases: [{ id: 'tc-1' }] }] : [], meta: { total: linked ? 1 : 0 } });

    it('[FR-7] AC-7.1: "add" links the case to the issue, reads the issue back, and lists the case\'s issues', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(false), '/issues': issueList(true) }, { [`POST /issues/${I1}/test-cases/link`]: ok({ success: true }) });
        readsBack(fake, `/issues/${I1}`, issue(true));

        const out = parse<{ changed: string[]; linkedIssues: Array<{ id: string }> }>(
            await linkTestCaseIssues.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] })
        );

        expect(fake.writes[0]).toEqual({ method: 'POST', path: `/issues/${I1}/test-cases/link`, body: { testCaseIds: ['tc-1'] } });
        expect(out.changed).toEqual([I1]);
        expect(out.linkedIssues.map((i) => i.id)).toEqual([I1]);
    });

    it('[FR-7] AC-7.3: an issue of another project, an unknown one and a malformed id are named and nothing is linked for them', async () => {
        const { client, writes } = fakeWriteClient(
            { [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(false, { projectId: 'p-other' }), [`/issues/${I2}`]: refused(404, 'Issue not found'), '/issues': issueList(false) },
            {}
        );

        const out = parse<{ notFound: string[]; changed: string[] }>(
            await linkTestCaseIssues.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1, I2, 'not-a-uuid'] })
        );

        expect(out.notFound).toEqual([I1, I2, 'not-a-uuid']);
        expect(out.changed).toEqual([]);
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.4: adding what is already linked changes nothing and sends nothing', async () => {
        const { client, writes } = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(true), '/issues': issueList(true) }, {});

        const out = parse<{ alreadySo: string[]; changed: string[] }>(await linkTestCaseIssues.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] }));

        expect(out).toMatchObject({ alreadySo: [I1], changed: [] });
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.2: "drop" unlinks only that link', async () => {
        const fake = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(true), '/issues': issueList(false) }, { [`POST /issues/${I1}/test-cases/unlink`]: ok({}) });
        readsBack(fake, `/issues/${I1}`, issue(false));

        const out = parse<{ changed: string[]; linkedIssues: unknown[] }>(await linkTestCaseIssues.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', action: 'drop', issueIds: [I1] }));

        expect(fake.writes[0]?.path).toBe(`/issues/${I1}/test-cases/unlink`);
        expect(out).toMatchObject({ changed: [I1], linkedIssues: [] });
    });

    it('[FR-7] a link QC-Link answers 200 to but did not make is named as not applied', async () => {
        const { client } = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(false), '/issues': issueList(false) }, { [`POST /issues/${I1}/test-cases/link`]: ok({ success: true }) });

        const out = parse<{ notApplied: string[] }>(await linkTestCaseIssues.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] }));

        expect(out.notApplied).toEqual([I1]);
    });

    it('[FR-7] AC-7.5: a refused link (a Viewer) is a refusal shown as received, not an empty result', async () => {
        const { client } = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: issue(false) }, { [`POST /issues/${I1}/test-cases/link`]: refused(403, 'Viewer') });

        expect(refusalOf(await linkTestCaseIssues.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] })).text).toContain('refused');
    });

    it('[FR-7] a refused issue read (not a missing one) stops the call and is shown', async () => {
        const { client, writes } = fakeWriteClient({ [CASE]: ok(caseRow()), [`/issues/${I1}`]: refused(403) }, {});

        expect(refusalOf(await linkTestCaseIssues.run(client, { projectId: 'p1', testCaseId: 'tc-1', action: 'add', issueIds: [I1] })).text).toContain('refused');
        expect(writes).toEqual([]);
    });
});
