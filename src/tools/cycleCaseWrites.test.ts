import { describe, it, expect } from 'vitest';
import { updateTestCycleCases, resolveCaseKeys, MAX_KEYS_PER_CALL } from './cycleCaseWrites.js';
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

    it('[FR-7] AC-7.7 / [150 FR-1] AC-1.3: more than 100 keys in one list is refused on a QC-Link without the batch lookup, before anything is sent', async () => {
        const keys = Array.from({ length: MAX_KEYS_PER_CALL + 1 }, (_, i) => `K-${i}`);
        const { client, writes, reads } = fakeWriteClient({}, {});
        expect(refusalOf(await updateTestCycleCases.run(client, { projectId: 'p', cycleId: 'c', addTestCaseKeys: keys })).text).toContain('2.50');
        expect(writes).toEqual([]);
        expect(reads).toEqual([]);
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

describe('[150 FR-2] add cases to an open cycle by selection', () => {
    const LIST = '/projects/p1/test-cases';
    const rows = (n: number, from = 1): Array<Record<string, unknown>> => Array.from({ length: n }, (_, i) => ({ id: `id-${from + i}`, key: `K-${from + i}`, labels: ['smoke'] }));
    const reads = (inCycle: number[], matched: Array<Record<string, unknown>>, total = matched.length): Record<string, ReturnType<typeof ok>> => ({
        [CYCLE]: ok(cycleRow()),
        [EXECUTIONS]: ok(inCycle.map((n) => exec(n))),
        [LIST]: ok({ items: matched, total }),
    });

    it('[150 FR-2] AC-2.1 a selection is previewed: nothing is written, the count of cases to add is shown with a fingerprint', async () => {
        const { client, writes } = fakeWriteClient(reads([1, 2], rows(5)), { [PUT]: ok({}) });
        const view = parse<{ preview: boolean; willAddFromSelection: number; selectionFingerprint: string; selection: { matched: number; alreadyInCycle: number } }>(
            await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } })
        );
        expect(writes).toEqual([]);
        expect(view.preview).toBe(true);
        expect(view.willAddFromSelection).toBe(3);
        expect(view.selection).toMatchObject({ matched: 5, alreadyInCycle: 2 });
        expect(view.selectionFingerprint).toHaveLength(12);
    });

    it('[150 FR-2] AC-2.2 repeated with the shown count and fingerprint, the cases are added and the cycle keeps its own', async () => {
        const first = fakeWriteClient(reads([1, 2], rows(5)), { [PUT]: ok({}) });
        const preview = parse<{ selectionFingerprint: string }>(await updateTestCycleCases.run(first.client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } }));
        const { client, writes } = fakeWriteClient(reads([1, 2], rows(5)), { [PUT]: ok({}) });
        const view = parse<{ changed: boolean; caseCount: number }>(
            await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' }, confirmAddCount: 3, selectionFingerprint: preview.selectionFingerprint })
        );
        expect(view.changed).toBe(true);
        expect(view.caseCount).toBe(5);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds.sort()).toEqual(['id-1', 'id-2', 'id-3', 'id-4', 'id-5']);
    });

    it('[150 FR-2] AC-2.7 a confirmation with the right count but a changed selection writes nothing and says it changed', async () => {
        const first = fakeWriteClient(reads([1], rows(4)), { [PUT]: ok({}) });
        const preview = parse<{ selectionFingerprint: string }>(await updateTestCycleCases.run(first.client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } }));
        // same number to add (3), different cases
        const { client, writes } = fakeWriteClient(reads([1], rows(3, 7)), { [PUT]: ok({}) });
        const view = parse<{ changed: boolean; changedSincePreview: boolean }>(
            await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' }, confirmAddCount: 3, selectionFingerprint: preview.selectionFingerprint })
        );
        expect(writes).toEqual([]);
        expect(view.changed).toBe(false);
        expect(view.changedSincePreview).toBe(true);
    });

    it('[150 FR-2] AC-2.3 a selection above 1,000 cases is refused and nothing is written', async () => {
        const { client, writes } = fakeWriteClient(reads([1], rows(100), 1500), { [PUT]: ok({}) });
        expect(refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { status: 'approved' } })).text).toContain('1000');
        expect(writes).toEqual([]);
    });

    it('[150 FR-2] AC-2.4 a closed cycle is refused before the selection is read', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('closed')) }, { [PUT]: ok({}) });
        expect(refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } })).text).toContain('closed');
        expect(writes).toEqual([]);
    });

    it('[150 FR-2] AC-2.5 a selection matching nothing, or only cases already present, changes nothing and says so', async () => {
        const none = fakeWriteClient(reads([1], []), { [PUT]: ok({}) });
        expect(parse<{ changed: boolean; note: string }>(await updateTestCycleCases.run(none.client, { projectId: 'p1', cycleId: 'cy-1', select: { label: 'nope' } })).note).toContain('matches no case');
        const present = fakeWriteClient(reads([1, 2], rows(2)), { [PUT]: ok({}) });
        const view = parse<{ changed: boolean }>(await updateTestCycleCases.run(present.client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } }));
        expect(view.changed).toBe(false);
        expect(present.writes).toEqual([]);
    });

    it('[150 FR-2] AC-2.6 a label selection matches exactly, not as a substring', async () => {
        const { client } = fakeWriteClient(
            reads([1], [{ id: 'id-2', key: 'K-2', labels: ['smoke'] }, { id: 'id-3', key: 'K-3', labels: ['smoke-extended'] }]),
            { [PUT]: ok({}) }
        );
        const view = parse<{ willAddFromSelection: number }>(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { label: 'smoke' } }));
        expect(view.willAddFromSelection).toBe(1);
    });

    it('[150 FR-2] AC-2.1 negative: source filters are refused by name on a QC-Link older than 2.24', async () => {
        const { client, writes } = fakeWriteClient(reads([1], rows(2)), { [PUT]: ok({}) }, '2.20.0');
        expect(refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { sourceIdPrefix: 'TC-X' } })).text).toContain('2.24');
        expect(writes).toEqual([]);
    });

    it('[150 FR-2] an empty select is refused at the boundary', () => {
        expect(updateTestCycleCases.schema.safeParse({ projectId: 'p1', cycleId: 'c', select: {} }).success).toBe(false);
    });

    it('[150 FR-2] AC-2.6 a selection that cannot be read to the end is refused with nothing written', async () => {
        const { client, writes } = fakeWriteClient(reads([1], rows(100), 5000), { [PUT]: ok({}) });
        const text = refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { label: 'smoke' } })).text;
        expect(text).toContain('read to the end');
        expect(writes).toEqual([]);
    });

    it('[150 NFR-2] the cycle closing between preview and confirm is a refusal from QC-Link, never a silent success', async () => {
        const first = fakeWriteClient(reads([1], rows(3)), { [PUT]: ok({}) });
        const preview = parse<{ selectionFingerprint: string }>(await updateTestCycleCases.run(first.client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' } }));
        const { client } = fakeWriteClient(reads([1], rows(3)), { [PUT]: { ok: false, failure: { kind: 'conflict', message: 'The cycle is closed.' } } });
        expect(
            refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', select: { folderId: 'f1' }, confirmAddCount: 2, selectionFingerprint: preview.selectionFingerprint })).text
        ).toContain('closed');
    });
});

describe('[150 FR-1] many case keys resolved in one request', () => {
    const NEW = '2.50.0';
    const BYKEYS = 'POST /projects/p1/test-cases/by-keys';
    const found = (...ns: number[]): ReturnType<typeof ok> => ok({ found: ns.map((n) => ({ key: `K-${n}`, id: `id-${n}` })), notFound: [] });

    it('[150 FR-1] AC-1.1 on QC-Link 2.50 the keys go in one lookup request, with no per-key requests, and unknown keys are reported', async () => {
        const reads = { [CYCLE]: ok(cycleRow()), [EXECUTIONS]: ok([exec(1)]) };
        const { client, writes, reads: seen } = fakeWriteClient(reads, { [BYKEYS]: found(2, 3), [PUT]: ok({}) }, NEW);
        const view = parse<Changed>(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-2', 'K-3', 'K-99'] }));
        expect(writes.filter((w) => w.path.endsWith('/by-keys'))).toHaveLength(1);
        expect(seen.some((r) => r.path.includes('/by-key/'))).toBe(false);
        expect(view.added).toEqual(['K-2', 'K-3']);
        expect(view.notFound).toEqual(['K-99']);
    });

    it('[150 FR-1] a key the server returns that was not asked for is ignored, never added to a cycle', async () => {
        const { client } = fakeWriteClient({}, { [BYKEYS]: ok({ found: [{ key: 'K-2', id: 'id-2' }, { key: 'K-77', id: 'id-77' }], notFound: [] }) }, NEW);
        const resolved = await resolveCaseKeys(client, 'p1', ['K-2']);
        expect(resolved).toEqual({ ids: new Map([['K-2', 'id-2']]), notFound: [] });
    });

    it('[150 FR-1] AC-1.2 on an older QC-Link the per-key path is used and the batch route is never called', async () => {
        const { client, writes } = fakeWriteClient(cycleOf(1), { [PUT]: ok({}) });
        await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-2'] });
        expect(writes.some((w) => w.path.endsWith('/by-keys'))).toBe(false);
    });

    it('[150 FR-1] AC-1.4 up to 200 keys per list are accepted on 2.50, and 201 is refused at the boundary', () => {
        const keys = Array.from({ length: 201 }, (_, i) => `K-${i}`);
        expect(updateTestCycleCases.schema.safeParse({ projectId: 'p', cycleId: 'c', addTestCaseKeys: keys.slice(0, 200) }).success).toBe(true);
        expect(updateTestCycleCases.schema.safeParse({ projectId: 'p', cycleId: 'c', addTestCaseKeys: keys }).success).toBe(false);
    });

    it('[150 FR-1] AC-1.4 more than 200 keys in one call is refused before anything is sent', async () => {
        const add = Array.from({ length: 150 }, (_, i) => `K-${i + 1}`);
        const drop = Array.from({ length: 150 }, (_, i) => `K-${i + 151}`);
        const { client, writes, reads } = fakeWriteClient({}, {}, NEW);
        const r = await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: add, dropTestCaseKeys: drop });
        expect(refusalOf(r).text).toMatch(/200 keys in one call/);
        expect(writes).toEqual([]);
        expect(reads).toEqual([]);
    });

    it('[150 FR-1] AC-1.1 a 200 answer without the two lists is refused as an unreadable answer, never read as "nothing found"', async () => {
        const reads = { [CYCLE]: ok(cycleRow()), [EXECUTIONS]: ok([]) };
        const { client, writes } = fakeWriteClient(reads, { [BYKEYS]: ok({ unexpected: true }), [PUT]: ok({}) }, NEW);
        const r = await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-1'] });
        expect(refusalOf(r).text).toMatch(/could not be read/);
        expect(writes.some((w) => w.path.startsWith('PUT'))).toBe(false);
    });

    it('[150 FR-1] AC-1.3 on an older QC-Link 101 keys given (one a duplicate) are still refused', async () => {
        const keys = [...Array.from({ length: 100 }, (_, i) => `K-${i + 1}`), 'K-1'];
        const { client, writes } = fakeWriteClient({}, {}, '2.49.0');
        const r = await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: keys });
        expect(refusalOf(r).text).toMatch(/2\.50/);
        expect(writes).toEqual([]);
    });

    it('[150 FR-1] negative: a refusal of the lookup itself (403, 404) reaches the caller and nothing is changed', async () => {
        const reads = { [CYCLE]: ok(cycleRow()), [EXECUTIONS]: ok([exec(1)]) };
        const { client, writes } = fakeWriteClient(reads, { [BYKEYS]: refused(404), [PUT]: ok({}) }, NEW);
        expect(refusalOf(await updateTestCycleCases.run(client, { projectId: 'p1', cycleId: 'cy-1', addTestCaseKeys: ['K-2'] })).text).toContain('not_found');
        expect(writes.some((w) => w.method === 'PUT')).toBe(false);
    });
});
