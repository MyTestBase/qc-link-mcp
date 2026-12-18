import { describe, it, expect } from 'vitest';
import { createTestCycle } from './cycleWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-2 (feature 128) — creating a cycle from keys and folders, against the shapes `qc-link-backend`
 * sends: a case by key is the bare row, the case list is `{ data, total }`, and a created cycle is
 * the bare cycle row (`testCycle.controller.ts#createTestCycle`).
 */
const tc = (n: number, status = 'ready'): Record<string, unknown> => ({ id: `id-${n}`, key: `ECOM-${n}`, title: `Case ${n}`, status });
const byKey = (n: number): string => `/projects/p1/test-cases/by-key/ECOM-${n}`;
const cycleRow = { id: 'cy-1', name: 'Smoke', status: 'planned', startDate: '2026-11-02', endDate: '2026-11-16' };
const CREATE = 'POST /projects/p1/test-cycles';

interface Created {
    created: boolean;
    preview?: boolean;
    caseCount: number;
    notFound: string[];
    cycle?: { id: string };
    datesDefaulted?: boolean;
    next?: string;
}

describe('FR-2: create_test_cycle', () => {
    it('[FR-2] AC-2.1: a cycle is created holding exactly the cases the keys name', async () => {
        const { client, writes } = fakeWriteClient({ [byKey(1)]: ok(tc(1)), [byKey(2)]: ok(tc(2)) }, { [CREATE]: ok(cycleRow) });

        const view = parse<Created>(
            await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1', 'ECOM-2'], startDate: '2026-11-02', endDate: '2026-11-16' })
        );

        expect(view.created).toBe(true);
        expect(view.cycle?.id).toBe('cy-1');
        expect(view.caseCount).toBe(2);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds).toEqual(['id-1', 'id-2']);
    });

    it('[FR-2] AC-2.2: a key that matches no case is reported, and the rest still make the cycle', async () => {
        const { client, writes } = fakeWriteClient({ [byKey(1)]: ok(tc(1)), [byKey(9)]: refused(404) }, { [CREATE]: ok(cycleRow) });

        const view = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1', 'ECOM-9'] }));

        expect(view.notFound).toEqual(['ECOM-9']);
        expect(view.caseCount).toBe(1);
        expect(writes).toHaveLength(1);
    });

    it('[FR-2] AC-2.2: when no key matches, no cycle is created', async () => {
        const { client, writes } = fakeWriteClient({ [byKey(9)]: refused(404) }, {});

        const text = refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-9'] })).text;

        expect(text).toContain('No cycle was created');
        expect(text).toContain('ECOM-9');
        expect(writes).toEqual([]);
    });

    it('[FR-2] AC-2.6: a refusal while resolving a key (not a 404) is surfaced and nothing is created', async () => {
        const { client, writes } = fakeWriteClient({ [byKey(1)]: refused(403) }, {});

        const text = refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1'] })).text;

        expect(text).toContain('refused');
        expect(writes).toEqual([]);
    });

    it('[FR-2] AC-2.6: QC-Link refusing the create itself (a Viewer) is an error result, not a cycle', async () => {
        const { client } = fakeWriteClient({ [byKey(1)]: ok(tc(1)) }, { [CREATE]: refused(403) });

        const text = refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1'] })).text;

        expect(text).toContain('Reason: refused');
    });

    it('[FR-2] AC-2.3: a folder selection is only previewed until the count is confirmed, then created without deprecated cases', async () => {
        const list = { data: [tc(1), tc(2), tc(3, 'deprecated')], total: 3 };
        const { client, reads, writes } = fakeWriteClient({ '/projects/p1/test-cases': ok(list) }, { [CREATE]: ok(cycleRow) });

        const preview = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Leases', folderId: 'f1' }));
        expect(preview.created).toBe(false);
        expect(preview.preview).toBe(true);
        expect(preview.caseCount).toBe(2);
        expect(writes).toEqual([]);
        expect(reads[0]?.query.hideDeprecated).toBe('true');

        const wrong = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Leases', folderId: 'f1', confirmCaseCount: 5 }));
        expect(wrong.created).toBe(false);
        expect(writes).toEqual([]);

        const made = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Leases', folderId: 'f1', confirmCaseCount: 2 }));
        expect(made.created).toBe(true);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds).toEqual(['id-1', 'id-2']);
    });

    it('[FR-2] AC-2.4: a selection of more than 50 cases is previewed too, however it was chosen', async () => {
        const all = Array.from({ length: 51 }, (_, i) => tc(i + 1));
        const { client, writes } = fakeWriteClient({ '/projects/p1/test-cases': ok({ data: all, total: 51 }) }, { [CREATE]: ok(cycleRow) });
        // 51 keys would need 51 lookups; the folder path proves the same threshold with one request.
        const view = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Big', folderId: 'f1' }));

        expect(view.preview).toBe(true);
        expect(view.caseCount).toBe(51);
        expect(writes).toEqual([]);
    });

    it('[FR-2] AC-2.5: with no dates the cycle starts today and ends 14 days later, and the answer says so', async () => {
        const { client, writes } = fakeWriteClient({ [byKey(1)]: ok(tc(1)) }, { [CREATE]: ok(cycleRow) });

        const view = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1'] }));

        const body = writes[0]?.body as { startDate: string; endDate: string };
        const days = (Date.parse(body.endDate) - Date.parse(body.startDate)) / 86_400_000;
        expect(days).toBe(14);
        expect(body.startDate).toBe(new Date().toISOString().slice(0, 10));
        expect(view.datesDefaulted).toBe(true);
    });

    it('[FR-2] an end date before the start, and a call that names no cases, are refused before any request', async () => {
        const { client, reads, writes } = fakeWriteClient({}, {});

        expect(refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'X', testCaseKeys: ['ECOM-1'], startDate: '2026-11-10', endDate: '2026-11-01' })).reason).toBe('invalid_arguments');
        expect(refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'X' })).reason).toBe('invalid_arguments');
        expect(reads).toEqual([]);
        expect(writes).toEqual([]);
    });

    it('[FR-2] looking up keys on a QC-Link older than 2.9 is refused by name, not guessed', async () => {
        const { client, reads } = fakeWriteClient({}, {}, '2.8');

        const text = refusalOf(await createTestCycle.run(client, { projectId: 'p1', name: 'X', testCaseKeys: ['ECOM-1'] })).text;

        expect(text).toContain('cannot look up test cases by key');
        expect(reads).toEqual([]);
    });

    it('[FR-2] the schema bounds the selection at the boundary', () => {
        expect(createTestCycle.schema.safeParse({ projectId: 'p1', name: '', testCaseKeys: ['a'] }).success).toBe(false);
        expect(createTestCycle.schema.safeParse({ projectId: 'p1', name: 'x', testCaseKeys: Array.from({ length: 101 }, (_, i) => `K-${i}`) }).success).toBe(false);
        expect(createTestCycle.schema.safeParse({ projectId: 'p1', name: 'x', startDate: 'tomorrow' }).success).toBe(false);
    });
});

describe('[150 FR-1] create_test_cycle resolves keys in one request on QC-Link 2.50', () => {
    it('[150 FR-1] AC-1.1 three keys use the by-keys lookup and no per-key request, an unknown key is reported', async () => {
        const BYKEYS = 'POST /projects/p1/test-cases/by-keys';
        const { client, writes } = fakeWriteClient(
            {},
            {
                [BYKEYS]: ok({ found: [{ key: 'ECOM-1', id: 'id-1' }, { key: 'ECOM-2', id: 'id-2' }], notFound: ['ECOM-9'] }),
                [CREATE]: ok(cycleRow),
            },
            '2.50.0'
        );
        const r = parse<Created>(await createTestCycle.run(client, { projectId: 'p1', name: 'Smoke', testCaseKeys: ['ECOM-1', 'ECOM-2', 'ECOM-9'] }));
        expect(r.notFound).toEqual(['ECOM-9']);
        expect(writes.filter((w) => w.path === '/projects/p1/test-cases/by-keys')).toHaveLength(1);
    });
});
