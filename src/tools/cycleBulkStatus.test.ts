import { describe, it, expect } from 'vitest';
import { setCycleResultsByFilter } from './cycleBulkStatus.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, parse, refusalOf } from '../../tests/support/fakeClient.js';

/** Feature 150 FR-4 — against the shapes `qc-link-backend` sends: executions are a bare array with `source`, `status`, `testCase`. */
const CYCLE = '/projects/p1/test-cycles/cy-1';
const EXECUTIONS = `${CYCLE}/executions`;
const FOLDERS = '/projects/p1/test-folders';
const BULK = `POST ${CYCLE}/executions/bulk-update`;
const folders = [
    { id: 'f1', name: 'Checkout' },
    { id: 'f2', name: 'Cards', parentFolderId: 'f1' },
    { id: 'f3', name: 'Login' },
];
const exec = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `e-${n}`,
    status: 'not_executed',
    source: 'manual',
    assigneeId: 'u1',
    testCase: { key: `K-${n}`, folderId: n <= 3 ? 'f1' : n <= 5 ? 'f2' : 'f3' },
    ...over,
});
const reads = (rows: Array<Record<string, unknown>>, status = 'in_progress'): Record<string, ReturnType<typeof ok>> => ({
    [CYCLE]: ok({ id: 'cy-1', name: 'R1', status, passedCount: 0, failedCount: 0, skippedCount: 0, notExecutedCount: rows.length }),
    [EXECUTIONS]: ok(rows),
    [FOLDERS]: ok(folders),
});
const base = { projectId: 'p1', cycleId: 'cy-1', status: 'skipped' as const };

describe('[150 FR-4] set_cycle_results_by_filter', () => {
    it('[150 FR-4] AC-4.1 without a confirmed count nothing is sent and the matching cases are listed with a fingerprint', async () => {
        const { client, writes } = fakeWriteClient(reads([1, 2, 3, 4, 5, 6].map((n) => exec(n))), { [BULK]: ok({}) });
        const view = parse<{ preview: boolean; matched: number; sampleKeys: string[]; fingerprint: string }>(
            await setCycleResultsByFilter.run(client, { ...base, folderId: 'f1' })
        );
        expect(writes).toEqual([]);
        expect(view.preview).toBe(true);
        expect(view.matched).toBe(5); // folder f1 and its sub-folder f2, not f3
        expect(view.sampleKeys).toContain('K-4');
        expect(view.sampleKeys).not.toContain('K-6');
        expect(view.fingerprint).toHaveLength(12);
    });

    it('[150 FR-4] AC-4.2 with the shown count and fingerprint the status is applied to exactly those executions and the totals come back', async () => {
        const rows = [1, 2, 3].map((n) => exec(n));
        const first = fakeWriteClient(reads(rows), { [BULK]: ok({}) });
        const { fingerprint } = parse<{ fingerprint: string }>(await setCycleResultsByFilter.run(first.client, { ...base, notes: 'env down' }));
        const { client, writes } = fakeWriteClient(reads(rows), { [BULK]: ok({}) });
        const view = parse<{ changed: boolean; count: number }>(await setCycleResultsByFilter.run(client, { ...base, notes: 'env down', confirmCount: 3, fingerprint }));
        expect(view.changed).toBe(true);
        expect(view.count).toBe(3);
        expect(writes[0]?.body).toEqual({ executionIds: ['e-1', 'e-2', 'e-3'], status: 'skipped', notes: 'env down' });
    });

    it('[150 FR-4] AC-4.3 a case that already has a result is left alone unless includeRecorded is true, and is counted', async () => {
        const rows = [exec(1), exec(2, { status: 'pass' }), exec(3)];
        const left = parse<{ matched: number; alreadyRecordedLeftAlone: number }>(
            await setCycleResultsByFilter.run(fakeWriteClient(reads(rows), { [BULK]: ok({}) }).client, base)
        );
        expect(left.matched).toBe(2);
        expect(left.alreadyRecordedLeftAlone).toBe(1);
        const all = parse<{ matched: number }>(await setCycleResultsByFilter.run(fakeWriteClient(reads(rows), { [BULK]: ok({}) }).client, { ...base, includeRecorded: true }));
        expect(all.matched).toBe(3);
    });

    it('[150 FR-4] AC-4.4 a closed cycle is refused by name and nothing is sent', async () => {
        const { client, writes } = fakeWriteClient(reads([exec(1)], 'closed'), { [BULK]: ok({}) });
        expect(refusalOf(await setCycleResultsByFilter.run(client, base)).text).toContain('closed');
        expect(writes).toEqual([]);
    });

    it('[150 FR-4] AC-4.5 a filter matching nothing changes nothing and says so', async () => {
        const { client, writes } = fakeWriteClient(reads([exec(1, { status: 'pass' })]), { [BULK]: ok({}) });
        const view = parse<{ changed: boolean; note: string }>(await setCycleResultsByFilter.run(client, base));
        expect(view.changed).toBe(false);
        expect(view.note).toContain('No execution matches');
        expect(writes).toEqual([]);
    });

    it('[150 FR-4] AC-4.6 more than 1,000 matching executions is refused', async () => {
        const rows = Array.from({ length: 1001 }, (_, i) => exec(i + 1));
        const { client, writes } = fakeWriteClient(reads(rows), { [BULK]: ok({}) });
        expect(refusalOf(await setCycleResultsByFilter.run(client, base)).text).toContain('1000');
        expect(writes).toEqual([]);
    });

    it('[150 FR-4] AC-4.7 automated results are never in the set and are counted', async () => {
        const rows = [exec(1), exec(2, { source: 'automated' }), exec(3, { source: 'automated', status: 'pass' })];
        const view = parse<{ matched: number; automatedLeftAlone: number; sampleKeys: string[] }>(
            await setCycleResultsByFilter.run(fakeWriteClient(reads(rows), { [BULK]: ok({}) }).client, base)
        );
        expect(view.matched).toBe(1);
        expect(view.automatedLeftAlone).toBe(2);
        expect(view.sampleKeys).toEqual(['K-1']);
    });

    it('[150 FR-4] AC-4.8 a confirmation with the right count but a changed set writes nothing and says it changed', async () => {
        const { fingerprint } = parse<{ fingerprint: string }>(
            await setCycleResultsByFilter.run(fakeWriteClient(reads([exec(1), exec(2)]), { [BULK]: ok({}) }).client, base)
        );
        const { client, writes } = fakeWriteClient(reads([exec(3), exec(4)]), { [BULK]: ok({}) });
        const view = parse<{ changed: boolean; changedSincePreview: boolean }>(await setCycleResultsByFilter.run(client, { ...base, confirmCount: 2, fingerprint }));
        expect(writes).toEqual([]);
        expect(view.changed).toBe(false);
        expect(view.changedSincePreview).toBe(true);
    });

    it('[150 FR-4] AC-4.4 negative: blocked is refused by name on a QC-Link older than 2.30, and a folder outside the project is refused', async () => {
        const { client, writes } = fakeWriteClient(reads([exec(1)]), { [BULK]: ok({}) });
        expect(refusalOf(await setCycleResultsByFilter.run(client, { ...base, status: 'blocked' })).text).toContain('2.30');
        expect(refusalOf(await setCycleResultsByFilter.run(client, { ...base, folderId: 'nope' })).text).toContain('not in this project');
        expect(writes).toEqual([]);
    });

    it('[150 FR-4] a status outside pass, fail, skipped and blocked is refused at the boundary', () => {
        expect(setCycleResultsByFilter.schema.safeParse({ ...base, status: 'passed-ish' }).success).toBe(false);
    });

    it('[150 FR-4] AC-4.4 a role that may not record results gets the 403 as a refusal, and a cycle closed between preview and confirm is refused', async () => {
        const rows = [exec(1), exec(2)];
        const { fingerprint } = parse<{ fingerprint: string }>(await setCycleResultsByFilter.run(fakeWriteClient(reads(rows), { [BULK]: ok({}) }).client, base));
        const forbidden = fakeWriteClient(reads(rows), { [BULK]: { ok: false, failure: { kind: 'forbidden', message: 'Tester role required.' } } });
        expect(refusalOf(await setCycleResultsByFilter.run(forbidden.client, { ...base, confirmCount: 2, fingerprint })).text).toContain('Tester role required');
        const closed = fakeWriteClient(reads(rows), { [BULK]: { ok: false, failure: { kind: 'conflict', message: 'The cycle is closed.' } } });
        expect(refusalOf(await setCycleResultsByFilter.run(closed.client, { ...base, confirmCount: 2, fingerprint })).text).toContain('closed');
    });

    it('[150 FR-4] AC-4.3 an explicit currentStatus still narrows when includeRecorded is true', async () => {
        const rows = [exec(1, { status: 'fail' }), exec(2, { status: 'pass' }), exec(3)];
        const view = parse<{ matched: number; sampleKeys: string[] }>(
            await setCycleResultsByFilter.run(fakeWriteClient(reads(rows), { [BULK]: ok({}) }).client, { ...base, includeRecorded: true, currentStatus: 'fail' })
        );
        expect(view.matched).toBe(1);
        expect(view.sampleKeys).toEqual(['K-1']);
    });

    it('[150 FR-4] AC-4.7 the preview says a case with several configurations counts once per configuration', async () => {
        const view = parse<{ countedBy: string }>(await setCycleResultsByFilter.run(fakeWriteClient(reads([exec(1)]), { [BULK]: ok({}) }).client, base));
        expect(view.countedBy).toContain('once per configuration');
    });
});
