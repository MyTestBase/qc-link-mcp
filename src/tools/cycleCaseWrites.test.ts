import { describe, it, expect } from 'vitest';
import { updateTestCycleCases, MAX_KEYS_PER_CALL } from './cycleCaseWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 129 (spec 0.4.0) FR-7 — against the shapes `qc-link-backend` sends: a cycle is the bare row, its
 * executions a bare array with `testCaseId` and `status` (one row per case per data row/configuration), a
 * case by key the bare case row, and a cycle update answers with the updated row.
 */
const CYCLE = '/projects/p1/test-cycles/cy-1';
const EXECUTIONS = `${CYCLE}/executions`;
const PUT = `PUT ${CYCLE}`;
const byKey = (key: string): string => `/projects/p1/test-cases/by-key/${key}`;
const caseRow = (n: number): Record<string, unknown> => ({ id: `id-${n}`, key: `K-${n}`, status: 'ready' });
const cycleRow = (status = 'planned'): Record<string, unknown> => ({ id: 'cy-1', name: 'Regression', status });
const exec = (n: number, status = 'not_executed'): Record<string, unknown> => ({ id: `e-${n}-${status}`, testCaseId: `id-${n}`, status });
const run = (n: number, status?: string): Record<string, unknown> => exec(n, status);

interface Changed {
    changed: boolean;
    preview?: boolean;
    added: string[];
    removed: string[];
    alreadyInCycle: string[];
    notInCycle: string[];
    notFound: string[];
    willRemove?: string[];
    caseCount?: number;
    caseCountAfter?: number;
    next?: string;
    note?: string;
}

const cycleOf = (...ns: number[]): Record<string, ReturnType<typeof ok>> => ({
    [CYCLE]: ok(cycleRow()),
    [EXECUTIONS]: ok(ns.map((n) => exec(n))),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [byKey(`K-${i + 1}`), ok(caseRow(i + 1))])),
});

describe('FR-7: update_test_cycle_cases', () => {
    it('[FR-7] AC-7.1: the cycle holds its former cases plus those added, and the answer lists what was added and the new count', async () => {
        const { client, writes } = fakeWriteClient(cycleOf(1, 2), { [PUT]: ok(cycleRow()) });

        const view = parse<Changed>(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-3'] }));

        expect(view).toMatchObject({ changed: true, added: ['K-3'], removed: [], caseCount: 3 });
        expect(writes).toHaveLength(1);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds.sort()).toEqual(['id-1', 'id-2', 'id-3']);
    });

    it('[FR-7] AC-7.1: a single case can be removed without a preview, and only the case set is sent', async () => {
        const { client, writes } = fakeWriteClient(cycleOf(1, 2, 3), { [PUT]: ok(cycleRow()) });

        const view = parse<Changed>(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-3'] }));

        expect(view).toMatchObject({ changed: true, removed: ['K-3'], caseCount: 2 });
        expect(Object.keys(writes[0]?.body as object)).toEqual(['testCaseIds']);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds.sort()).toEqual(['id-1', 'id-2']);
    });

    it('[FR-7] AC-7.1: adding and removing in one call gives the set former + added − removed', async () => {
        const { client, writes } = fakeWriteClient(cycleOf(1, 2, 3), { [PUT]: ok(cycleRow()) });

        const view = parse<Changed>(
            await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-4'], dropTestCaseKeys: ['K-1'] })
        );

        expect(view).toMatchObject({ added: ['K-4'], removed: ['K-1'], caseCount: 3 });
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds.sort()).toEqual(['id-2', 'id-3', 'id-4']);
    });

    it('[FR-7] AC-7.2: already-in-cycle, not-in-cycle and unknown keys are each named and change nothing; a case with several executions counts once', async () => {
        const reads = { ...cycleOf(1), [EXECUTIONS]: ok([exec(1), exec(1)]), [byKey('K-99')]: refused(404) };
        const { client, writes } = fakeWriteClient(reads, {});

        const view = parse<Changed>(
            await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-1', 'K-99'], dropTestCaseKeys: ['K-2'] })
        );

        expect(view).toMatchObject({ changed: false, alreadyInCycle: ['K-1'], notInCycle: ['K-2'], notFound: ['K-99'] });
        expect(view.note).toContain('nothing was changed');
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.2: a key named both to add and to remove is refused before anything is read', async () => {
        const { client, writes, reads } = fakeWriteClient({}, {});

        const text = refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-1'], dropTestCaseKeys: ['K-1'] })).text;

        expect(text).toContain('K-1');
        expect(text).toContain('both to add and to remove');
        expect(writes).toEqual([]);
        expect(reads).toEqual([]);
    });

    it('[FR-7] AC-7.3: a case that already has a result is never removed — whole call refused, naming it, nothing sent', async () => {
        const reads = { ...cycleOf(1, 2, 3), [EXECUTIONS]: ok([exec(1), run(2, 'pass'), exec(3)]) };
        const { client, writes } = fakeWriteClient(reads, {});

        const refusal = refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-2', 'K-3'] }));

        expect(refusal.reason).toBe('case_has_result');
        expect(refusal.text).toContain('K-2');
        expect(refusal.text).not.toContain('K-3 already');
        expect(refusal.text).toContain('Nothing was changed');
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.3: a case with one run and one not-run execution counts as having a result', async () => {
        const reads = { ...cycleOf(1), [EXECUTIONS]: ok([exec(1), run(1, 'fail')]) };
        const { client, writes } = fakeWriteClient(reads, {});

        const refusal = refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-1'] }));

        expect(refusal.reason).toBe('case_has_result');
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.3: a case with a result can still be ADDED to (already present) without removing anything', async () => {
        const reads = { ...cycleOf(1, 2), [EXECUTIONS]: ok([run(1, 'pass'), exec(2)]) };
        const { client, writes } = fakeWriteClient(reads, { [PUT]: ok(cycleRow()) });

        const view = parse<Changed>(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-3'] }));

        expect(view.added).toEqual(['K-3']);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds.sort()).toEqual(['id-1', 'id-2', 'id-3']);
    });

    it('[FR-7] AC-7.4: removing more than one case is previewed and sends nothing until the count is confirmed', async () => {
        const reads = cycleOf(1, 2, 3, 4);

        const preview = fakeWriteClient(reads, {});
        const view = parse<Changed>(await updateTestCycleCases.run(preview.client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-3', 'K-4'] }));
        expect(view).toMatchObject({ changed: false, preview: true, willRemove: ['K-3', 'K-4'], caseCountAfter: 2 });
        expect(view.next).toContain('confirmDropCount: 2');
        expect(preview.writes).toEqual([]);

        const wrong = fakeWriteClient(reads, {});
        await updateTestCycleCases.run(wrong.client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-3', 'K-4'], confirmDropCount: 1 });
        expect(wrong.writes).toEqual([]);

        const confirmed = fakeWriteClient(reads, { [PUT]: ok(cycleRow()) });
        const done = parse<Changed>(await updateTestCycleCases.run(confirmed.client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-3', 'K-4'], confirmDropCount: 2 }));
        expect(done).toMatchObject({ changed: true, removed: ['K-3', 'K-4'], caseCount: 2 });
        expect(confirmed.writes).toHaveLength(1);
    });

    it('[FR-7] AC-7.5: a closed cycle is refused before anything is sent', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('closed')) }, {});

        const refusal = refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-1'] }));

        expect(refusal.reason).toBe('closed_cycle');
        expect(refusal.text).toContain('cannot be changed');
        expect(writes).toEqual([]);
    });

    it('[FR-7] AC-7.6: a call that would leave no cases is refused; nothing to change says so', async () => {
        const empty = fakeWriteClient(cycleOf(1, 2), {});
        const text = refusalOf(await updateTestCycleCases.run(empty.client, { projectId: 'p1', cycleId: 'cy-1', dropTestCaseKeys: ['K-1', 'K-2'], confirmDropCount: 2 })).text;
        expect(text).toContain('no cases');
        expect(empty.writes).toEqual([]);

        const none = fakeWriteClient({}, {});
        expect(refusalOf(await updateTestCycleCases.run(none.client, { projectId: 'p1', cycleId: 'cy-1' })).text).toContain('nothing to change');
    });

    it('[FR-7] AC-7.7: more than 100 keys in one list is refused at the boundary', () => {
        const keys = Array.from({ length: MAX_KEYS_PER_CALL + 1 }, (_, i) => `K-${i}`);
        expect(updateTestCycleCases.schema.safeParse({ projectId: 'p', cycleId: 'c', addTestCaseKeys: keys }).success).toBe(false);
        expect(updateTestCycleCases.schema.safeParse({ projectId: 'p', cycleId: 'c', dropTestCaseKeys: keys.slice(0, 100) }).success).toBe(true);
    });

    it('[FR-7] AC-7.8: a refusal from QC-Link (409, unknown cycle) reaches the caller as an error', async () => {
        const conflict = fakeWriteClient(cycleOf(1, 2), { [PUT]: refused(409) });
        expect(refusalOf(await updateTestCycleCases.run(conflict.client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-3'] })).text).toContain('not an empty result');

        const gone = fakeWriteClient({ [CYCLE]: refused(404) }, {});
        expect(refusalOf(await updateTestCycleCases.run(gone.client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-3'] })).text).toContain('not_found');
        expect(gone.writes).toEqual([]);
    });

    it('[FR-4] AC-4.4: the tool says it changes QC-Link, never deletes a case, and has no delete in its schema', () => {
        expect(updateTestCycleCases.description).toMatch(/^CHANGES QC-LINK:/);
        expect(updateTestCycleCases.description).toContain('does not delete the case');
        expect(Object.keys(updateTestCycleCases.schema.shape).join(' ')).not.toMatch(/delete|purge/i);
    });
});
