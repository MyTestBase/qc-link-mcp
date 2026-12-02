import { describe, it, expect } from 'vitest';
import { getExecutionHistory } from './executionHistory.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 144 FR-2 — execution history, against the shapes in backend contract 2.31:
 * `{ success, data: [...], meta: { page, limit, total, totalPages } }`, each attempt an execution
 * plus `counted`; a case's executions across cycles carry `cycle` and `configuration`.
 */
const CASE = '/projects/p1/test-cases/tc1/executions';
const ATTEMPTS = '/projects/p1/test-cycles/cy1/executions/ex1/attempts';
const CHANGES = '/projects/p1/test-cycles/cy1/executions/ex1/changes';

const attempt = (n: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `ex${n}`,
    status: n === 2 ? 'fail' : 'pass',
    executedAt: `2026-11-0${n}T10:00:00Z`,
    executedByName: 'Quinn Ayres',
    recordedVia: 'assistant',
    origin: 'manual_assistant',
    provenance: 'live',
    isCurrent: n === 1,
    counted: n === 1,
    recordedByTokenId: 'tok-secret-id',
    cycle: { id: 'cy1', name: 'Release 12', status: 'open', extra: 'x' },
    configuration: { id: 'cf1', name: 'Chrome', dimension: 'browser' },
    ...extra,
});

interface View { items: Array<Record<string, unknown>>; total: number; page: number }

describe('FR-2: get_execution_history', () => {
    it('[FR-2] AC-2.1: a case across cycles is read newest first with who, when, how and whether it counts', async () => {
        const { client, calls } = fakeClient({ [CASE]: ok({ success: true, data: [attempt(1), attempt(2)], meta: { page: 1, limit: 25, total: 2, totalPages: 1 } }) }, '2.31');
        const view = parse<View>(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1' }));
        expect(calls[0]?.path).toBe(CASE);
        expect(view.total).toBe(2);
        expect(view.items[0]).toMatchObject({ id: 'ex1', result: 'pass', executedBy: 'Quinn Ayres', recordedVia: 'assistant', isCurrent: true, counted: true });
        expect(view.items[0]?.cycle).toEqual({ id: 'cy1', name: 'Release 12', status: 'open' });
    });

    it('[FR-2] NFR-1: no token id or value is carried into the answer', async () => {
        const { client } = fakeClient({ [CASE]: ok({ data: [attempt(1)], meta: { total: 1 } }) }, '2.31');
        const text = JSON.stringify(parse<View>(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1' })));
        expect(text).not.toContain('tok-secret-id');
        expect(text).not.toMatch(/tokenId/i);
    });

    it('[FR-2] AC-2.2: result, cycle, configuration, tester and current-only narrow the read at QC-Link', async () => {
        const { client, calls } = fakeClient({ [CASE]: ok({ data: [], meta: { total: 0 } }) }, '2.31');
        await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1', result: 'fail', cycleId: 'cy1', configurationId: 'cf1', testerId: 'u1', currentOnly: true });
        expect(calls[0]?.query).toMatchObject({ status: 'fail', testCycleId: 'cy1', configurationId: 'cf1', executedById: 'u1', current: 'true' });
    });

    it('[FR-2] AC-2.2: plan and build filters need contract 2.38 and are refused by name below it', async () => {
        const old = fakeClient({}, '2.31');
        const text = refusalOf(await getExecutionHistory.run(old.client, { projectId: 'p1', testCaseId: 'tc1', buildId: 'b1' })).text;
        expect(text).toContain('2.38');
        expect(old.calls).toEqual([]);
        const fresh = fakeClient({ [CASE]: ok({ data: [], meta: { total: 0 } }) }, '2.38');
        await getExecutionHistory.run(fresh.client, { projectId: 'p1', testCaseId: 'tc1', planId: 'none', buildId: 'b1' });
        expect(fresh.calls[0]?.query).toMatchObject({ planId: 'none', buildId: 'b1' });
    });

    it('[FR-2] AC-2.3: the attempts of a case in a cycle are read by any execution id', async () => {
        const { client, calls } = fakeClient({ [ATTEMPTS]: ok({ data: [attempt(1), attempt(2)], meta: { total: 2 } }) }, '2.31');
        const view = parse<View>(await getExecutionHistory.run(client, { projectId: 'p1', cycleId: 'cy1', executionId: 'ex1' }));
        expect(calls[0]?.path).toBe(ATTEMPTS);
        expect(view.items.map((i) => i.id)).toEqual(['ex1', 'ex2']);
    });

    it('[FR-2] AC-2.4: the change log of one attempt is read, with no token id', async () => {
        const entry = { action: 'status_changed', at: '2026-11-02T10:00:00Z', actor: { firstName: 'Quinn', lastName: 'Ayres' }, via: 'assistant', tokenId: 'tok-1', before: { status: 'pass' }, after: { status: 'fail' } };
        const { client, calls } = fakeClient({ [CHANGES]: ok({ data: [entry], meta: { total: 1 } }) }, '2.31');
        const view = parse<View>(await getExecutionHistory.run(client, { projectId: 'p1', cycleId: 'cy1', executionId: 'ex1', view: 'changes' }));
        expect(calls[0]?.path).toBe(CHANGES);
        expect(view.items[0]).toEqual({ action: 'status_changed', at: '2026-11-02T10:00:00Z', actor: 'Quinn Ayres', via: 'assistant', before: { status: 'pass' }, after: { status: 'fail' } });
    });

    it('[FR-2] AC-2.5: paging is pushed to QC-Link and the total is reported', async () => {
        const { client, calls } = fakeClient({ [CASE]: ok({ data: [attempt(1)], meta: { page: 2, limit: 1, total: 3, totalPages: 3 } }) }, '2.31');
        const view = parse<View>(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1', page: 2, pageSize: 1 }));
        expect(calls[0]?.query).toMatchObject({ page: 2, limit: 1 });
        expect(view.total).toBe(3);
    });

    it('[FR-2] AC-2.6: below contract 2.31 the tool is refused by name and nothing is requested', async () => {
        const { client, calls } = fakeClient({}, '2.30');
        const text = refusalOf(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1' })).text;
        expect(text).toContain('2.31');
        expect(calls).toEqual([]);
    });

    it('[FR-2] the two ways of asking are not mixed, and an execution needs its cycle', async () => {
        const { client, calls } = fakeClient({}, '2.31');
        expect(refusalOf(await getExecutionHistory.run(client, { projectId: 'p1' })).text).toContain('either testCaseId');
        expect(refusalOf(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1', executionId: 'ex1', cycleId: 'cy1' })).text).toContain('either testCaseId');
        expect(refusalOf(await getExecutionHistory.run(client, { projectId: 'p1', executionId: 'ex1' })).text).toContain('needs cycleId');
        expect(refusalOf(await getExecutionHistory.run(client, { projectId: 'p1', cycleId: 'cy1', executionId: 'ex1', result: 'fail' })).text).toContain('result');
        expect(calls).toEqual([]);
    });

    it('[FR-2] a 404 is reported as refused data, never an empty history', async () => {
        const { client } = fakeClient({ [CASE]: refused(404, 'Test case not found') }, '2.31');
        const text = refusalOf(await getExecutionHistory.run(client, { projectId: 'p1', testCaseId: 'tc1' })).text;
        expect(text).toContain('not an empty result');
    });
});
