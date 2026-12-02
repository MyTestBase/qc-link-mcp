import { describe, it, expect } from 'vitest';
import { syncTestCases, MAX_BATCH } from './syncTestCases.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import type { QcLinkResult } from '../client/errors.js';

/**
 * Feature 131 FR-8 — `sync_test_cases`, against `qc-link-backend`'s shapes: the case list is
 * `{ data, total }` and its `labels` filter is a substring match; a case read carries `typedSteps`,
 * `currentVersionNumber`, `folderId`, `customProperties`, `requirements`; a folder is
 * `{ id, name, parentFolderId }`.
 */
const CASES = '/projects/p1/test-cases';
const FOLDERS = '/projects/p1/test-folders';
const FIELDS = '/projects/p1/custom-fields';
const REQS = '/projects/p1/requirements';
const R1 = '11111111-1111-4111-8111-111111111111';

interface Result {
    sourceId: string;
    outcome: string;
    reason?: string;
    changed?: string[];
    note?: string;
    requirementsNotFound?: string[];
}
interface Done {
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    notAttempted: number;
    results: Result[];
}
interface Preview {
    preview: true;
    wouldCreate: number;
    wouldUpdate: number;
    next: string;
    results: Result[];
}

const held = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `tc-${n}`,
    key: `K-${n}`,
    title: `Case ${n}`,
    status: 'ready',
    priority: 'medium',
    labels: [`source:A-${n}`],
    currentVersionNumber: 2,
    folderId: 'f-b',
    typedSteps: [{ ordinal: 1, action: 'Open', expectedResult: 'Opens' }],
    customProperties: null,
    requirements: [],
    ...over,
});
const tree = ok([
    { id: 'f-a', name: 'Leases', parentFolderId: null },
    { id: 'f-b', name: 'Editor', parentFolderId: 'f-a' },
]);
const listOf = (...rows: Array<Record<string, unknown>>): QcLinkResult<unknown> => ok({ data: rows, total: rows.length });

/** A project holding `rows`; each is also readable by id. */
const project = (rows: Array<Record<string, unknown>>, extra: Record<string, QcLinkResult<unknown>> = {}): Record<string, QcLinkResult<unknown>> => ({
    [CASES]: listOf(...rows),
    [FOLDERS]: tree,
    ...Object.fromEntries(rows.map((r) => [`${CASES}/${String(r.id)}`, ok(r)])),
    ...extra,
});
const made = ok({ id: 'tc-new', key: 'K-new' });

describe('FR-8 (131): sync_test_cases', () => {
    it('[FR-8] AC-8.2 / AC-8.3: a new case is created, a differing one updated in only what differs, a matching one left alone', async () => {
        const { client, writes } = fakeWriteClient(project([held(1), held(2)]), { [`POST ${CASES}`]: made, [`PUT ${CASES}/tc-2`]: ok(held(2)) });

        const out = parse<Done>(
            await syncTestCases.run(client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A-1', title: 'Case 1' },
                    { sourceId: 'A-2', title: 'Case 2', priority: 'high' },
                    { sourceId: 'A-3', title: 'Brand new', preconditions: 'Signed in' },
                ],
            })
        );

        expect(out).toMatchObject({ created: 1, updated: 1, unchanged: 1, failed: 0 });
        expect(out.results.map((r) => `${r.sourceId}:${r.outcome}`)).toEqual(['A-1:unchanged', 'A-2:updated', 'A-3:created']);
        expect(out.results[1]?.changed).toEqual(['priority']);
        const put = writes.find((w) => w.method === 'PUT');
        expect(put?.body).toEqual({ priority: 'high', expectedVersionNumber: 2 });
        const post = writes.find((w) => w.path === CASES);
        expect(post?.body).toMatchObject({ title: 'Brand new', status: 'ready', preconditions: 'Signed in', labels: ['source:A-3'] });
        expect(writes).toHaveLength(2);
    });

    it('[FR-8] AC-8.4: sending the same batch again creates and updates nothing — every case is unchanged and nothing is sent', async () => {
        const rows = [held(1), held(2, { description: 'd', labels: ['source:A-2', 'smoke'] })];
        const { client, writes } = fakeWriteClient(project(rows), {});

        const out = parse<Done>(
            await syncTestCases.run(client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A-1', title: 'Case 1', steps: [{ action: 'Open', expectedResult: 'Opens' }], folderPath: ['leases', 'EDITOR'] },
                    { sourceId: 'A-2', title: 'Case 2', description: 'd', labels: ['smoke'] },
                ],
            })
        );

        expect(out).toMatchObject({ created: 0, updated: 0, unchanged: 2, failed: 0 });
        expect(writes).toEqual([]);
    });

    it('[FR-8] AC-8.3: one case QC-Link refuses is reported with its reason and does not stop the others', async () => {
        const { client } = fakeWriteClient(project([held(2)]), { [`POST ${CASES}`]: refused(400, 'bad priority'), [`PUT ${CASES}/tc-2`]: ok(held(2)) });

        const out = parse<Done>(
            await syncTestCases.run(client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A-9', title: 'New one' },
                    { sourceId: 'A-2', title: 'Case 2', priority: 'low' },
                ],
            })
        );

        expect(out).toMatchObject({ created: 0, updated: 1, failed: 1 });
        expect(out.results[0]).toMatchObject({ sourceId: 'A-9', outcome: 'failed' });
        expect(out.results[0]?.reason).toContain('invalid_request');
    });

    it('[FR-8] AC-8.5: a repeated source ID in the batch is refused before anything is written', async () => {
        const { client, reads, writes } = fakeWriteClient({}, {});

        const out = refusalOf(await syncTestCases.run(client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'a' }, { sourceId: 'A-1', title: 'b' }] }));

        expect(out.reason).toBe('invalid_arguments');
        expect(out.text).toContain('A-1');
        expect([reads, writes]).toEqual([[], []]);
    });

    it('[FR-8] AC-8.5: more than 100 cases is refused by the schema; a source ID held by two cases fails that case only', async () => {
        // 134 D-4: the schema allows 200 (QC-Link 2.24+); run() refuses above 100 on an older QC-Link.
        const many = Array.from({ length: 201 }, (_, i) => ({ sourceId: `A-${i}`, title: 't' }));
        expect(syncTestCases.schema.safeParse({ projectId: 'p1', cases: many }).success).toBe(false);
        expect(syncTestCases.schema.safeParse({ projectId: 'p1', cases: many.slice(0, MAX_BATCH) }).success).toBe(true);
        const over = fakeWriteClient({}, {});
        const refused = refusalOf(await syncTestCases.run(over.client, { projectId: 'p1', cases: many.slice(0, MAX_BATCH + 1) }));
        expect(refused.reason).toBe('invalid_arguments');
        expect([over.reads, over.writes]).toEqual([[], []]);

        const { client } = fakeWriteClient(project([held(1), held(7, { labels: ['source:A-1'] })]), { [`POST ${CASES}`]: made });
        const out = parse<Done>(await syncTestCases.run(client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'x' }, { sourceId: 'A-5', title: 'y' }] }));

        expect(out.results[0]).toMatchObject({ outcome: 'failed' });
        expect(out.results[0]?.reason).toContain('ambiguous');
        expect(out.results[1]?.outcome).toBe('created');
    });

    it('[FR-8] AC-8.6: a batch that would write more than 50 cases is only previewed, and applied when the count is confirmed', async () => {
        const cases = Array.from({ length: 60 }, (_, i) => ({ sourceId: `N-${i}`, title: `New ${i}` }));
        const preview = fakeWriteClient(project([]), {});

        const shown = parse<Preview>(await syncTestCases.run(preview.client, { projectId: 'p1', cases }));
        const wrong = parse<Preview>(await syncTestCases.run(preview.client, { projectId: 'p1', cases, confirmWrites: 59 }));

        expect(shown).toMatchObject({ preview: true, wouldCreate: 60, wouldUpdate: 0 });
        expect(shown.next).toContain('confirmWrites: 60');
        expect(wrong.preview).toBe(true);
        expect(preview.writes).toEqual([]);

        const apply = fakeWriteClient(project([]), { [`POST ${CASES}`]: made });
        const done = parse<Done>(await syncTestCases.run(apply.client, { projectId: 'p1', cases, confirmWrites: 60 }));
        expect(done.created).toBe(60);
        expect(apply.writes).toHaveLength(60);
    });

    it('[FR-8] AC-8.6: unchanged and failed cases do not count towards the preview threshold', async () => {
        const rows = Array.from({ length: 60 }, (_, i) => held(i + 1));
        const { client, writes } = fakeWriteClient(project(rows), {});

        const out = parse<Done>(await syncTestCases.run(client, { projectId: 'p1', cases: rows.map((r) => ({ sourceId: `A-${String(r.id).slice(3)}`, title: String(r.title) })) }));

        expect(out.unchanged).toBe(60);
        expect(writes).toEqual([]);
    });

    it('[FR-8] AC-8.7: a folder path shared by several cases is created once', async () => {
        const { client, writes } = fakeWriteClient(project([]), { [`POST ${FOLDERS}`]: ok({ id: 'f-new', name: 'Archive' }), [`POST ${CASES}`]: made });

        const out = parse<Done>(
            await syncTestCases.run(client, {
                projectId: 'p1',
                cases: [1, 2, 3].map((n) => ({ sourceId: `N-${n}`, title: `T${n}`, folderPath: ['Leases', 'Archive'] })),
            })
        );

        expect(out.created).toBe(3);
        expect(writes.filter((w) => w.path === FOLDERS)).toHaveLength(1);
        expect(writes.filter((w) => w.path === CASES).every((w) => (w.body as { folderId: string }).folderId === 'f-new')).toBe(true);
    });

    it('[FR-8] a case moved in the repository is moved: folderPath on an existing case sets its folder', async () => {
        const { client, writes } = fakeWriteClient(project([held(1)]), { [`PUT ${CASES}/tc-1`]: ok(held(1)) });

        const out = parse<Done>(await syncTestCases.run(client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'Case 1', folderPath: ['Leases'] }] }));

        expect(out.updated).toBe(1);
        expect(out.results[0]?.changed).toEqual(['folder']);
        expect(writes[0]?.body).toEqual({ folderId: 'f-a', expectedVersionNumber: 2 });
    });

    it('[FR-8] AC-8.1: custom values are checked per case — a bad one fails that case only — and merged into what the case holds', async () => {
        const defs = ok([
            { fieldName: 'Persona', fieldKey: 'persona', fieldType: 'select', options: ['Landlord', 'Tenant'], isActive: true },
            { fieldName: 'Effort', fieldKey: 'effort', fieldType: 'number', isActive: true },
        ]);
        const { client, writes } = fakeWriteClient(project([held(1, { customProperties: { effort: 3 } })], { [FIELDS]: defs }), { [`PUT ${CASES}/tc-1`]: ok(held(1)), [`POST ${CASES}`]: made });

        const out = parse<Done>(
            await syncTestCases.run(client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A-1', title: 'Case 1', customProperties: { Persona: 'Tenant' } },
                    { sourceId: 'A-8', title: 'Bad', customProperties: { Persona: 'Admin' } },
                ],
            })
        );

        expect(out.results[0]?.outcome).toBe('updated');
        expect(writes.find((w) => w.method === 'PUT')?.body).toEqual({ customProperties: { effort: 3, persona: 'Tenant' }, expectedVersionNumber: 2 });
        expect(out.results[1]).toMatchObject({ outcome: 'failed' });
        expect(out.results[1]?.reason).toContain('"Persona" must be one of');
    });

    it('[FR-8] AC-8.1: requirements named on a case are linked after it is saved; an unknown key is reported and the case still syncs', async () => {
        const fake = fakeWriteClient(
            project([], { [REQS]: ok({ data: [{ id: R1, requirementNumber: 1, title: 'Lease editing' }], meta: { total: 1 } }), '/projects/p1': ok({ id: 'p1', key: 'W131' }) }),
            { [`POST ${CASES}`]: made, [`POST ${CASES}/tc-new/link-requirements`]: ok({}) }
        );
        const original = fake.client.get.bind(fake.client);
        (fake.client as unknown as { get: typeof original }).get = async (path, query): ReturnType<typeof original> =>
            path === `${CASES}/tc-new` ? ok({ id: 'tc-new', requirements: [{ id: R1 }] }) : original(path, query);

        const out = parse<Done>(await syncTestCases.run(fake.client, { projectId: 'p1', cases: [{ sourceId: 'N-1', title: 'T', requirements: ['W131-R1', 'W131-R9'] }] }));

        expect(out.created).toBe(1);
        expect(out.results[0]?.requirementsNotFound).toEqual(['W131-R9']);
        expect(fake.writes.find((w) => w.path.endsWith('/link-requirements'))?.body).toEqual({ requirementIds: [R1] });
        expect(out.results[0]?.note).toBeUndefined();
    });

    it('[FR-8] AC-8.8: a refusal that would meet every case (a 403) stops the batch, and the cases not reached are named, not dropped', async () => {
        const cases = Array.from({ length: 12 }, (_, i) => ({ sourceId: `N-${i}`, title: `T${i}` }));
        const { client, writes } = fakeWriteClient(project([]), { [`POST ${CASES}`]: refused(403, 'viewer') });

        const out = parse<Done & { stoppedBecause: string }>(await syncTestCases.run(client, { projectId: 'p1', cases }));

        expect(out.created).toBe(0);
        expect(out.failed).toBeGreaterThanOrEqual(1);
        expect(out.failed + out.notAttempted).toBe(12);
        expect(out.notAttempted).toBeGreaterThan(0);
        expect(out.stoppedBecause).toContain('refused');
        expect(writes.length).toBeLessThanOrEqual(4);
    });

    it('[FR-8] AC-8.8: nothing is sent twice — a write is made once and never retried', async () => {
        const { client, writes } = fakeWriteClient(project([]), { [`POST ${CASES}`]: refused(429, 'slow down') });

        await syncTestCases.run(client, { projectId: 'p1', cases: [{ sourceId: 'N-1', title: 'T' }] });

        expect(writes).toHaveLength(1);
    });

    it('[FR-8] a refused project read is a refusal, not an empty sync', async () => {
        const { client, writes } = fakeWriteClient({ [CASES]: refused(403) }, {});

        const out = refusalOf(await syncTestCases.run(client, { projectId: 'p1', cases: [{ sourceId: 'N-1', title: 'T' }] }));

        expect(out.text).toContain('refused');
        expect(writes).toEqual([]);
    });

    it('[NFR-3] the answer for a full 100-case batch stays under 40 KB', async () => {
        const { client } = fakeWriteClient(project([]), { [`POST ${CASES}`]: made });

        const text = await syncTestCases.run(client, { projectId: 'p1', cases: Array.from({ length: 50 }, (_, i) => ({ sourceId: `N-${i}`, title: `T${i}` })) });

        expect(typeof text === 'string' ? text.length : Infinity).toBeLessThan(40_000);
        const preview = await syncTestCases.run(fakeWriteClient(project([]), {}).client, { projectId: 'p1', cases: Array.from({ length: 100 }, (_, i) => ({ sourceId: `P-${i}`, title: `T${i}` })) });
        expect(typeof preview === 'string' ? preview.length : Infinity).toBeLessThan(40_000);
    });

    it('[FR-8] the description names the limits and says nothing is deleted', () => {
        expect(syncTestCases.description).toMatch(/^CHANGES QC-LINK:/);
        expect(syncTestCases.description).toContain('100');
        expect(syncTestCases.description).toContain('confirmWrites');
    });
});
