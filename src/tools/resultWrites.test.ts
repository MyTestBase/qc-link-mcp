import { describe, it, expect } from 'vitest';
import { recordTestResults, MAX_RESULTS_TOTAL } from './resultWrites.js';
import { CYCLE_STATUSES } from './cycleStatusWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-3 (feature 128) — publishing manual results, against the assistant route's real shape
 * (`resultAssistant.service.ts#recordManual`, contract 2.11): `{ success, data: { results: [{ index,
 * outcome, code?, message? }] } }`, the index being the position in what was **sent**.
 */
const PATH = 'POST /projects/p1/test-cycles/cy-1/results';
const CYCLE = '/projects/p1/test-cycles/cy-1';
const cycle = { id: 'cy-1', passedCount: 1, failedCount: 1, skippedCount: 0, notExecutedCount: 0, disagreeingCount: 0 };

interface View {
    sent: number;
    notSent: number;
    outcomes: Record<string, number>;
    partial: boolean;
    results: Array<{ index: number; testCaseKey: string; outcome: string; code?: string; message?: string }>;
    cycleCounts: Record<string, number> | string;
}

describe('FR-3: record_test_results', () => {
    it('[FR-3] AC-3.1 / AC-3.7: each result is sent by case key with its notes, and no executor field exists', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'recorded' }, { index: 1, outcome: 'recorded' }] } }) }
        );

        await recordTestResults.run(client, {
            projectId: 'p1',
            cycleId: 'cy-1',
            results: [
                { testCaseKey: 'ECOM-1', status: 'pass' },
                { testCaseKey: 'ECOM-2', status: 'FAIL', notes: 'amount wrong', clientResultId: 'run1-2' },
            ],
        });

        expect(writes[0]?.body).toEqual({
            results: [
                { testCaseKey: 'ECOM-1', status: 'pass' },
                { testCaseKey: 'ECOM-2', status: 'fail', message: 'amount wrong', clientResultId: 'run1-2' },
            ],
        });
        expect(JSON.stringify(writes[0]?.body)).not.toMatch(/executor/i);
        expect(recordTestResults.schema.shape).not.toHaveProperty('executor');
    });

    it('[FR-3] AC-3.2: an outcome for every result, and the cycle counts afterwards', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'recorded' }, { index: 1, outcome: 'updated' }] } }) }
        );

        const view = parse<View>(
            await recordTestResults.run(client, {
                projectId: 'p1',
                cycleId: 'cy-1',
                results: [{ testCaseKey: 'ECOM-1', status: 'pass' }, { testCaseKey: 'ECOM-2', status: 'fail' }],
            })
        );

        expect(view.results.map((r) => [r.testCaseKey, r.outcome])).toEqual([['ECOM-1', 'recorded'], ['ECOM-2', 'updated']]);
        expect(view.outcomes).toEqual({ recorded: 1, updated: 1 });
        expect(view.partial).toBe(false);
        expect(view.cycleCounts).toEqual({ pass: 1, fail: 1, skipped: 0, not_executed: 0 });
    });

    it('[FR-3] AC-3.2 / AC-3.6: a partly failing batch is reported as partial, with the reason per item', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            {
                [PATH]: ok({
                    success: true,
                    data: { results: [{ index: 0, outcome: 'recorded' }, { index: 1, outcome: 'unmatched', code: 'KEY_NOT_FOUND', message: 'No such case' }] },
                }),
            }
        );

        const view = parse<View>(
            await recordTestResults.run(client, {
                projectId: 'p1',
                cycleId: 'cy-1',
                results: [{ testCaseKey: 'ECOM-1', status: 'pass' }, { testCaseKey: 'NOPE-1', status: 'pass' }],
            })
        );

        expect(view.partial).toBe(true);
        expect(view.results[1]).toEqual(expect.objectContaining({ testCaseKey: 'NOPE-1', outcome: 'unmatched', code: 'KEY_NOT_FOUND' }));
    });

    it('[FR-3] AC-3.3: sending the same batch again is reported as duplicates', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'duplicate' }] } }) }
        );

        const view = parse<View>(
            await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'pass' }] })
        );

        expect(view.outcomes).toEqual({ duplicate: 1 });
        expect(view.partial).toBe(false);
    });

    it('[FR-3] AC-3.4: blocked is refused by name, and the other results are still sent with their original positions kept', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'recorded' }, { index: 1, outcome: 'recorded' }] } }) }
        );

        const view = parse<View>(
            await recordTestResults.run(client, {
                projectId: 'p1',
                cycleId: 'cy-1',
                results: [
                    { testCaseKey: 'ECOM-1', status: 'pass' },
                    { testCaseKey: 'ECOM-2', status: 'blocked', notes: 'env down' },
                    { testCaseKey: 'ECOM-3', status: 'fail' },
                ],
            })
        );

        expect((writes[0]?.body as { results: unknown[] }).results).toHaveLength(2);
        expect(view.notSent).toBe(1);
        expect(view.results.map((r) => [r.index, r.testCaseKey, r.outcome])).toEqual([[0, 'ECOM-1', 'recorded'], [1, 'ECOM-2', 'rejected'], [2, 'ECOM-3', 'recorded']]);
        expect(view.results[1]?.message).toContain('"blocked" is not an outcome this QC-Link has');
        expect(view.results[1]?.message).toContain('contract 2.30');
        expect(view.partial).toBe(true);
    });

    it('[FR-3] AC-3.4: when every result is blocked, nothing is sent', async () => {
        const { client, writes } = fakeWriteClient({}, {});

        const text = refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'blocked' }] })).text;

        expect(text).toContain('blocked');
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.5: more than the 2,000 ceiling (or none) is refused at the boundary', () => {
        const many = Array.from({ length: MAX_RESULTS_TOTAL + 1 }, (_, i) => ({ testCaseKey: `K-${i}`, status: 'pass' }));
        expect(recordTestResults.schema.safeParse({ projectId: 'p1', cycleId: 'c', results: many }).success).toBe(false);
        expect(recordTestResults.schema.safeParse({ projectId: 'p1', cycleId: 'c', results: many.slice(0, MAX_RESULTS_TOTAL) }).success).toBe(true);
        expect(recordTestResults.schema.safeParse({ projectId: 'p1', cycleId: 'c', results: [] }).success).toBe(false);
    });

    it('[FR-3] AC-3.6 / FR-6: a cycle of another project, or a read token, is an error result - never a success', async () => {
        const gone = fakeWriteClient({ [CYCLE]: refused(404) }, {});
        const text = refusalOf(await recordTestResults.run(gone.client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'pass' }] })).text;
        expect(text).toContain('not_found');

        const readOnly = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: { ok: false, failure: { kind: 'token_read_only', message: 'read-only token' } } });
        expect(refusalOf(await recordTestResults.run(readOnly.client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'pass' }] })).reason).toBe('token_read_only');
    });

    it('[FR-3] a failed read of the cycle afterwards does not hide that the results were recorded', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'recorded' }] } }) }
        );
        const original = client.get.bind(client);
        let reads = 0;
        // the read before recording succeeds (the cycle is open); the read after it fails
        client.get = (async (path: string, query?: Record<string, string | number | undefined>) => {
            reads += 1;
            return reads === 1 ? original(path, query) : refused(500);
        }) as typeof client.get;

        const view = parse<View>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'pass' }] }));

        expect(view.outcomes).toEqual({ recorded: 1 });
        expect(String(view.cycleCounts)).toContain('not available');
    });
});

describe('FR-6 (feature 129): a closed cycle keeps its results', () => {
    const one = [{ testCaseKey: 'ECOM-1', status: 'pass' }];

    it('[FR-6] AC-6.1 / AC-6.2: a closed cycle is refused before anything is sent, saying nothing was recorded and what to do instead', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok({ ...cycle, name: 'Regression', status: 'closed' }) }, {});

        const refusal = refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [...one, { testCaseKey: 'ECOM-2', status: 'fail' }] }));

        expect(refusal.reason).toBe('closed_cycle');
        expect(refusal.text).toContain('Regression');
        expect(refusal.text).toContain('results of a closed cycle cannot be changed');
        expect(refusal.text).toContain('Nothing was recorded');
        expect(refusal.text).toContain('duplicate_test_cycle');
        expect(writes).toEqual([]);
    });

    it('[FR-6] AC-6.3: a cycle in any other status records exactly as before', async () => {
        for (const status of CYCLE_STATUSES.filter((s) => s !== 'closed')) {
            const { client, writes } = fakeWriteClient(
                { [CYCLE]: ok({ ...cycle, status }) },
                { [PATH]: ok({ success: true, data: { results: [{ index: 0, outcome: 'recorded' }] } }) }
            );

            const view = parse<View>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: one }));

            expect({ status, recorded: view.outcomes.recorded }).toEqual({ status, recorded: 1 });
            expect(writes).toHaveLength(1);
        }
    });

    it('[FR-6] AC-6.4: a cycle the user cannot see is refused as not found and nothing is sent', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: refused(404) }, {});

        const text = refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: one })).text;

        expect(text).toContain('not_found');
        expect(writes).toEqual([]);
    });

    it('[FR-6] AC-6.1: results rejected locally (blocked) do not cause a read of the cycle, and a closed cycle is not read twice', async () => {
        const blocked = fakeWriteClient({}, {});
        await recordTestResults.run(blocked.client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'ECOM-1', status: 'blocked' }] });
        expect(blocked.reads).toEqual([]);

        const closed = fakeWriteClient({ [CYCLE]: ok({ ...cycle, status: 'closed' }) }, {});
        await recordTestResults.run(closed.client, { projectId: 'p1', cycleId: 'cy-1', results: one });
        expect(closed.reads).toHaveLength(1);
    });
});

describe('[150 FR-3] record_test_results at scale', () => {
    const many = (n: number): Array<{ testCaseKey: string; status: string }> => Array.from({ length: n }, (_, i) => ({ testCaseKey: `K-${i}`, status: 'pass' }));
    const echo = (body: unknown): ReturnType<typeof ok> => {
        const sentBody = (body as { results: unknown[] }).results;
        return ok({ success: true, data: { results: sentBody.map((_, index) => ({ index, outcome: 'recorded' })) } });
    };

    it('[150 FR-3] AC-3.1 450 results go in 3 requests, the cycle is read twice, and one outcome per result comes back in order', async () => {
        const { client, writes, reads } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: echo });
        const view = parse<View>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(450) }));
        expect(writes.map((w) => (w.body as { results: unknown[] }).results.length)).toEqual([200, 200, 50]);
        expect(reads.filter((r) => r.path === CYCLE)).toHaveLength(2);
        expect(view.sent).toBe(450);
        expect(view.partial).toBe(false);
        expect(view.results).toHaveLength(450);
        expect(view.results.map((r) => r.index)).toEqual(Array.from({ length: 450 }, (_, i) => i));
        expect(view.results[449]?.testCaseKey).toBe('K-449');
        expect(view.outcomes).toEqual({ recorded: 450 });
    });

    it('[150 FR-3] AC-3.2 a failure in the second of three requests keeps the first, sends no third, and says which are which', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: (body, call) => (call === 2 ? { ok: false, failure: { kind: 'server_error', message: 'boom' } } : echo(body)) }
        );
        const view = parse<View & { stoppedBecause: string; requests: number }>(
            await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(450) })
        );
        expect(writes).toHaveLength(2);
        expect(view.sent).toBe(200);
        expect(view.notSent).toBe(50);
        expect((view as unknown as { failed: number }).failed).toBe(200);
        expect(view.partial).toBe(true);
        expect(view.stoppedBecause).toContain('boom');
        expect(view.outcomes).toEqual({ recorded: 200, failed: 200, not_sent: 50 });
        expect(view.results[0]?.outcome).toBe('recorded');
        expect(view.results[250]?.outcome).toBe('failed');
        expect(view.results[250]?.message).toContain('may or may not');
        expect(view.results[449]?.outcome).toBe('not_sent');
    });

    it('[150 FR-3] AC-3.2 a locally rejected result plus a later failing request keeps every index and count right', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [PATH]: (body, call) => (call === 2 ? { ok: false, failure: { kind: 'server_error', message: 'boom' } } : echo(body)) }
        );
        const input = [{ testCaseKey: 'BAD-1', status: 'nonsense' }, ...many(400)];
        const view = parse<View & { failed: number }>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: input }));
        expect(view.results).toHaveLength(401);
        expect(view.results[0]?.outcome).toBe('rejected');
        expect(view.sent + view.notSent + view.failed).toBe(401);
        expect(view.results.map((r) => r.index)).toEqual(Array.from({ length: 401 }, (_, i) => i));
    });

    it('[150 NFR-1] 1,000 results are recorded in exactly 5 requests', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: echo });
        await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(1000) });
        expect(writes).toHaveLength(5);
    });

    it('[150 FR-3] AC-3.2 negative: a failure of the very first request is a plain refusal with nothing recorded', async () => {
        const { client } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: { ok: false, failure: { kind: 'token_read_only', message: 'read-only token' } } });
        expect(refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(450) })).text).toContain('read-only token');
    });

    it('[150 FR-3] AC-3.3 a case key repeated in one call is refused before anything is sent', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: echo });
        const text = refusalOf(
            await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'pass' }, { testCaseKey: 'A-1', status: 'fail' }] })
        ).text;
        expect(text).toContain('A-1');
        expect(text).toContain('Nothing was sent');
        expect(writes).toEqual([]);
    });

    it('[150 FR-3] AC-3.4 a closed cycle sends nothing, however many results', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok({ ...cycle, status: 'closed', name: 'R1' }) }, { [PATH]: echo });
        expect(refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(450) })).text).toContain('closed');
        expect(writes).toEqual([]);
    });

    it('[150 FR-3] AC-3.5 200 results or fewer is one request, as before', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [PATH]: echo });
        await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: many(200) });
        expect(writes).toHaveLength(1);
    });

    it('[150 FR-3] AC-3.6 more than 2,000 results is refused at the boundary', () => {
        expect(recordTestResults.schema.safeParse({ projectId: 'p1', cycleId: 'c', results: many(2001) }).success).toBe(false);
    });
});
