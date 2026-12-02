import { describe, it, expect } from 'vitest';
import { listTestCycles, getTestCycle } from './testCycles.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-6 — test cycles and their executions, against the shapes `qc-link-backend` sends:
 *
 * - cycles:     `{ data: TestCycle[], total, page, limit, totalPages }` (`testCycle.service.ts`)
 * - one cycle:  the bare `TestCycle` row (`testCycle.controller.ts#getTestCycle` — no `data` wrapper)
 * - executions: a **bare array of every execution in the cycle** (`testCycleExecution.service.ts`
 *   `#getExecutions`) — not paged; `page`/`limit` are ignored. `status` is one of
 *   `not_executed | pass | fail | skipped`.
 */
const cycle = (n: number): Record<string, unknown> => ({
    id: `cy-${n}`,
    name: `Sprint ${n} regression`,
    status: 'in_progress',
    startDate: '2026-10-01T00:00:00.000Z',
    endDate: '2026-10-14T00:00:00.000Z',
    passedCount: 0,
});

const execution = (n: number, status: string): Record<string, unknown> => ({
    id: `ex-${n}`,
    testCaseId: `tc-${n}`,
    testCase: { id: `tc-${n}`, key: `ECOM-${n}`, title: `Case ${n}`, priority: 'high', status: 'active' },
    status,
    executedBy: status === 'not_executed' ? null : { firstName: 'Meera', lastName: 'Iyer' },
    endTime: status === 'not_executed' ? null : '2026-10-10T10:00:00.000Z',
});

const CYCLE_PATH = '/projects/p1/test-cycles/cy-1';
const EXECUTIONS_PATH = '/projects/p1/test-cycles/cy-1/executions';

interface CycleView {
    cycle: Record<string, unknown>;
    executionsTotal: number;
    executionsShown: number;
    resultCounts: Record<string, number>;
    countsCoverAllExecutions: boolean;
    hasMore: boolean;
    executions: Array<Record<string, unknown>>;
}

describe('FR-6: test cycles and executions', () => {
    it('[FR-6] AC-6.1 / FC-MCP-25: listing returns identifier, name, status and date range for each', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-cycles': ok({ data: [cycle(1), cycle(2)], total: 2, page: 1, limit: 25, totalPages: 1 }),
        });

        const page = parse<{ items: Array<Record<string, unknown>>; total: number }>(
            await listTestCycles.run(client, { projectId: 'p1' })
        );

        expect(calls[0]).toEqual({ path: '/projects/p1/test-cycles', query: { page: 1, limit: 25 } });
        expect(page.items[0]).toEqual({
            id: 'cy-1',
            name: 'Sprint 1 regression',
            status: 'in_progress',
            startDate: '2026-10-01T00:00:00.000Z',
            endDate: '2026-10-14T00:00:00.000Z',
        });
        expect(page.total).toBe(2);
    });

    it('[FR-6] AC-6.2 / FC-MCP-26: reading a cycle returns its executions, each with its case and recorded result', async () => {
        const { client } = fakeClient({
            [CYCLE_PATH]: ok(cycle(1)),
            [EXECUTIONS_PATH]: ok([execution(1, 'pass'), execution(2, 'fail')]),
        });

        const view = parse<CycleView>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.cycle).toMatchObject({ id: 'cy-1', name: 'Sprint 1 regression' });
        expect(view.executions).toEqual([
            {
                id: 'ex-1',
                testCase: { id: 'tc-1', key: 'ECOM-1', title: 'Case 1', priority: 'high', status: 'active' },
                result: 'pass',
                executedBy: 'Meera Iyer',
                executedAt: '2026-10-10T10:00:00.000Z',
            },
            expect.objectContaining({ id: 'ex-2', result: 'fail' }),
        ]);
    });

    it('[FR-6] AC-6.3 / FC-MCP-27: the summary counts executions by result, covering the whole cycle', async () => {
        const { client } = fakeClient({
            [CYCLE_PATH]: ok(cycle(1)),
            [EXECUTIONS_PATH]: ok([
                execution(1, 'pass'),
                execution(2, 'pass'),
                execution(3, 'fail'),
                execution(4, 'skipped'),
                execution(5, 'not_executed'),
            ]),
        });

        const view = parse<CycleView>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.resultCounts).toEqual({ pass: 2, fail: 1, skipped: 1, not_executed: 1 });
        expect(view.executionsTotal).toBe(5);
        expect(view.countsCoverAllExecutions).toBe(true);
    });

    it('[FR-6] AC-6.3 / FR-10: on a cycle bigger than a page, counts still cover every execution and the page is bounded', async () => {
        // QC-Link returns every execution at once. The counts are therefore taken over all of them,
        // while only the requested page of executions is listed — so a 60-case cycle neither floods
        // the context nor reports one page's counts as the cycle's.
        const all = Array.from({ length: 60 }, (_, i) => execution(i + 1, i < 40 ? 'pass' : 'fail'));
        const { client } = fakeClient({ [CYCLE_PATH]: ok(cycle(1)), [EXECUTIONS_PATH]: ok(all) });

        const first = parse<CycleView>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', pageSize: 25 }));
        const third = parse<CycleView>(
            await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', page: 3, pageSize: 25 })
        );

        expect(first.executionsShown).toBe(25);
        expect(first.executions).toHaveLength(25);
        expect(first.executionsTotal).toBe(60);
        expect(first.hasMore).toBe(true);
        expect(first.resultCounts).toEqual({ pass: 40, fail: 20 });
        expect(first.countsCoverAllExecutions).toBe(true);
        expect(third.executions.map((e) => e.id)).toEqual(all.slice(50).map((e) => e.id));
        expect(third.hasMore).toBe(false);
    });

    it('[FR-6] AC-6.3: an execution with no recorded result is counted as not run, never dropped', async () => {
        const { client } = fakeClient({
            [CYCLE_PATH]: ok(cycle(1)),
            [EXECUTIONS_PATH]: ok([{ id: 'ex-x', testCaseId: 'tc-x' }]),
        });

        const view = parse<CycleView>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.resultCounts).toEqual({ not_run: 1 });
    });

    it('[FR-6] a refused execution list is a refusal, not a cycle with no executions', async () => {
        const { client } = fakeClient({ [CYCLE_PATH]: ok(cycle(1)), [EXECUTIONS_PATH]: refused(403) });

        const text = refusalOf(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' })).text;

        expect(text).toContain('refused');
        expect(text).not.toContain('resultCounts');
    });

    it('[FR-6] a cycle of another project is a refusal, and its executions are never asked for', async () => {
        const { client, calls } = fakeClient({ [CYCLE_PATH]: refused(404, 'Test cycle not found') });

        const text = refusalOf(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' })).text;

        expect(text).toContain('not_found');
        expect(calls.map((call) => call.path)).toEqual([CYCLE_PATH]);
    });

    it('[FR-6] AC-6.4 / FC-MCP-65: counts are QC-Link\'s own cycle totals, so a case with two results counts once', async () => {
        // Case 1 has a manual not-run row and an automated pass: two rows, one case, effective status pass.
        // Tallying rows would give { pass: 1, not_executed: 2 }; QC-Link's totals say two cases.
        const { client } = fakeClient({
            [CYCLE_PATH]: ok({ ...cycle(1), passedCount: 1, failedCount: 0, skippedCount: 0, notExecutedCount: 1, disagreeingCount: 0 }),
            [EXECUTIONS_PATH]: ok([
                { ...execution(1, 'not_executed'), effectiveStatus: 'pass', origin: 'manual' },
                { ...execution(1, 'pass'), id: 'ex-1b', effectiveStatus: 'pass', origin: 'automated_api' },
                { ...execution(2, 'not_executed'), effectiveStatus: 'not_executed', origin: 'manual' },
            ]),
        });

        const view = parse<CycleView & { countsBasis: string; disagreeingCases: number }>(
            await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' })
        );

        expect(view.resultCounts).toEqual({ pass: 1, fail: 0, skipped: 0, not_executed: 1 });
        expect(view.countsBasis).toBe('cycle_totals');
        expect(view.disagreeingCases).toBe(0);
        expect(view.executionsTotal).toBe(3);
    });

    it('[FR-6] AC-6.4 / FC-MCP-65: each execution carries its effective status, disagreement and origin', async () => {
        const { client } = fakeClient({
            [CYCLE_PATH]: ok({ ...cycle(1), passedCount: 0, failedCount: 1, skippedCount: 0, notExecutedCount: 0, disagreeingCount: 1 }),
            [EXECUTIONS_PATH]: ok([{ ...execution(1, 'pass'), effectiveStatus: 'fail', disagreeing: true, origin: 'automated_api' }]),
        });

        const view = parse<CycleView & { disagreeingCases: number }>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.disagreeingCases).toBe(1);
        expect(view.executions[0]).toEqual(
            expect.objectContaining({ result: 'pass', effectiveStatus: 'fail', disagreeing: true, origin: 'automated_api' })
        );
    });

    it('[FR-6] AC-6.4: a cycle that reports only some of its totals is not presented as having them', async () => {
        const { client } = fakeClient({
            [CYCLE_PATH]: ok({ ...cycle(1), passedCount: 5 }),
            [EXECUTIONS_PATH]: ok([execution(1, 'fail')]),
        });

        const view = parse<CycleView & { countsBasis: string }>(await getTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.resultCounts).toEqual({ fail: 1 });
        expect(view.countsBasis).toBe('execution_rows');
    });
});

describe('FR-8: excludeClosed on the cycle list (contract 2.22)', () => {
    const LIST = '/projects/p1/test-cycles';
    const page = (items: Array<Record<string, unknown>>): ReturnType<typeof ok> => ok({ data: items, total: items.length, page: 1, limit: 25, totalPages: 1 });

    it('[FR-8] AC-8.1: on 2.22 excludeClosed: true is sent to QC-Link as the string true, and the answer says closed cycles were left out', async () => {
        const { client, calls } = fakeClient({ [LIST]: page([cycle(1)]) }, '2.22');

        const answer = parse<{ items: unknown[]; total: number; closedLeftOut: boolean; note: string }>(await listTestCycles.run(client, { projectId: 'p1', excludeClosed: true }));

        expect(calls[0]).toEqual({ path: LIST, query: { page: 1, limit: 25, excludeClosed: 'true' } });
        expect(answer.total).toBe(1);
        expect(answer.closedLeftOut).toBe(true);
        expect(answer.note).toContain('Closed cycles were left out');
    });

    it('[FR-8] AC-8.4: an empty answer with closed cycles left out says no OPEN cycles, not no cycles', async () => {
        const { client } = fakeClient({ [LIST]: page([]) }, '2.22');

        const answer = parse<{ items: unknown[]; note: string }>(await listTestCycles.run(client, { projectId: 'p1', excludeClosed: true }));

        expect(answer.items).toEqual([]);
        expect(answer.note).toContain('no open cycles, not no cycles');
    });

    it('[FR-8] AC-8.2: absent or false asks for nothing extra and carries no note', async () => {
        for (const args of [{ projectId: 'p1' }, { projectId: 'p1', excludeClosed: false }]) {
            const { client, calls } = fakeClient({ [LIST]: page([cycle(1)]) }, '2.22');

            const answer = parse<Record<string, unknown>>(await listTestCycles.run(client, args));

            expect(calls[0]?.query).toEqual({ page: 1, limit: 25 });
            expect('closedLeftOut' in answer).toBe(false);
            expect('note' in answer).toBe(false);
        }
    });

    it('[FR-8] AC-8.3: below 2.22 excludeClosed: true is refused by name, naming contract 2.22, before any request', async () => {
        const { client, calls } = fakeClient({ [LIST]: page([cycle(1)]) }, '2.21');

        const refusal = refusalOf(await listTestCycles.run(client, { projectId: 'p1', excludeClosed: true }));

        expect(refusal.reason).toBe('unsupported');
        expect(refusal.text).toContain('excludeClosed');
        expect(refusal.text).toContain('2.22');
        expect(calls).toEqual([]);
    });

    it('[FR-8] AC-8.3: below 2.22, absent or false still lists every cycle as before', async () => {
        const { client, calls } = fakeClient({ [LIST]: page([cycle(1), cycle(2)]) }, '2.21');

        const answer = parse<{ total: number }>(await listTestCycles.run(client, { projectId: 'p1', excludeClosed: false }));

        expect(answer.total).toBe(2);
        expect(calls[0]?.query).toEqual({ page: 1, limit: 25 });
    });

    it('[FR-8] a refusal while excludeClosed is on is shown, never an empty list', async () => {
        const { client } = fakeClient({ [LIST]: refused(403) }, '2.22');

        const refusal = refusalOf(await listTestCycles.run(client, { projectId: 'p1', excludeClosed: true }));

        expect(refusal.reason).toBe('refused');
    });
});
