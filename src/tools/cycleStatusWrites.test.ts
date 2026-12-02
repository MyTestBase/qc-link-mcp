import { describe, it, expect } from 'vitest';
import { duplicateTestCycle, updateTestCycleStatus, CYCLE_STATUSES } from './cycleStatusWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * Feature 129 — against the shapes `qc-link-backend` sends: a cycle is the bare row with its
 * `configurationIds` (`testCycle.service.ts#getTestCycleById`), executions are a bare array with one row
 * per case per data row/configuration (`testCycleExecution.controller.ts#getExecutions`), and an update
 * answers with the updated row.
 */
const CYCLE = '/projects/p1/test-cycles/cy-1';
const PUT = `PUT ${CYCLE}`;
const CREATE = 'POST /projects/p1/test-cycles';
const cycleRow = (status: string, iteration = 1): Record<string, unknown> => ({
    id: 'cy-1',
    name: 'Regression',
    status,
    iteration,
    description: 'Payments',
    startDate: '2026-11-02T00:00:00.000Z',
    endDate: '2026-11-16T00:00:00.000Z',
    ownerId: 'u-1',
    configurationIds: [],
});

interface Changed {
    changed: boolean;
    cycle: { status: string; previousStatus?: string };
    iteration?: { before?: number; after?: number; moved?: boolean };
    note?: string;
}

describe('FR-1: update_test_cycle_status', () => {
    it('[FR-1] AC-1.1: the cycle is moved to the status asked and the answer gives the previous and the new status', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('planned')) }, { [PUT]: ok(cycleRow('in_progress')) });

        const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'in_progress' }));

        expect(view.changed).toBe(true);
        expect(view.cycle.previousStatus).toBe('planned');
        expect(view.cycle.status).toBe('in_progress');
        expect(writes).toHaveLength(1);
    });

    it('[FR-1] AC-1.1: every one of the five statuses can be set from an open cycle', async () => {
        for (const status of CYCLE_STATUSES) {
            const from = status === 'planned' ? 'in_progress' : 'planned';
            const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow(from)) }, { [PUT]: ok(cycleRow(status)) });

            const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status }));

            expect({ status, new: view.cycle.status }).toEqual({ status, new: status });
            expect((writes[0]?.body as { status: string }).status).toBe(status);
        }
    });

    it('[FR-1] AC-1.2: a status outside the five is refused at the boundary', () => {
        expect(updateTestCycleStatus.schema.safeParse({ projectId: 'p1', cycleId: 'c', status: 'duplicate' }).success).toBe(false);
        expect(updateTestCycleStatus.schema.safeParse({ projectId: 'p1', cycleId: 'c', status: 'complete' }).success).toBe(false);
        expect(updateTestCycleStatus.schema.safeParse({ projectId: 'p1', cycleId: 'c', status: 'closed' }).success).toBe(true);
    });

    it('[FR-1] AC-1.3: asking for the status the cycle already has sends nothing and says so', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('completed')) }, {});

        const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'completed' }));

        expect(view.changed).toBe(false);
        expect(view.note).toContain('already completed');
        expect(writes).toEqual([]);
    });

    it('[FR-1] AC-1.4: only the status is sent — no name, dates, owner, cases or iteration', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('planned')) }, { [PUT]: ok(cycleRow('cancelled')) });

        await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'cancelled' });

        expect(writes[0]?.body).toEqual({ status: 'cancelled' });
    });

    it('[FR-1] AC-1.5: a cycle that does not exist or belongs to another project is refused as not found', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: refused(404) }, {});

        const text = refusalOf(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'completed' })).text;

        expect(text).toContain('not_found');
        expect(text).toContain('not an empty result');
        expect(writes).toEqual([]);
    });

    it('[FR-1] AC-1.6: reopening a completed cycle on a QC-Link that does not bump says the iteration was NOT changed', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('completed', 1)) },
            { [PUT]: ok(cycleRow('in_progress', 1)) }
        );

        const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'in_progress' }));

        expect(view.iteration).toMatchObject({ before: 1, after: 1, moved: false });
        expect(view.note).toContain('did not change its iteration');
    });

    it('[FR-1] AC-1.6: when QC-Link does bump it on a reopen, the answer reports the move (read back, never computed or sent)', async () => {
        let reads = 0;
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('completed', 1)) }, { [PUT]: ok(cycleRow('planned', 2)) });
        const original = client.get.bind(client);
        client.get = (async (path: string, query?: Record<string, string | number | undefined>) => {
            reads += 1;
            // the first read is the cycle as it was; the read after the update is the cycle as QC-Link now holds it
            return reads === 1 ? original(path, query) : ok(cycleRow('planned', 2));
        }) as typeof client.get;

        const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'planned' }));

        expect(view.iteration).toMatchObject({ before: 1, after: 2, moved: true });
        expect(view.note).toContain('from 1 to 2');
        expect(writes[0]?.body).toEqual({ status: 'planned' });
    });

    it('[FR-1] AC-1.6: a move that is not a reopen (planned to in progress) does not claim anything about the iteration', async () => {
        const { client } = fakeWriteClient({ [CYCLE]: ok(cycleRow('planned', 3)) }, { [PUT]: ok(cycleRow('in_progress', 3)) });

        const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'in_progress' }));

        expect(view.iteration?.moved).toBeUndefined();
        expect(view.note).toBeUndefined();
    });
});

describe('FR-2: a closed cycle cannot be changed', () => {
    it('[FR-2] AC-2.1 / AC-2.2: any status is refused before anything is sent, as an error that says nothing was changed', async () => {
        for (const status of CYCLE_STATUSES) {
            const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('closed')) }, {});

            const text = refusalOf(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status })).text;

            expect({ status, refused: text.includes('closed_cycle') }).toEqual({ status, refused: true });
            expect(text).toContain('cannot be changed');
            expect(text).toContain('web app');
            expect(text).toContain('Nothing was changed');
            expect(writes).toEqual([]);
        }
    });

    it('[FR-2] AC-2.3: closing is allowed from every other status', async () => {
        for (const from of ['planned', 'in_progress', 'completed', 'cancelled']) {
            const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow(from)) }, { [PUT]: ok(cycleRow('closed')) });

            const view = parse<Changed>(await updateTestCycleStatus.run(client, { projectId: 'p1', cycleId: 'cy-1', status: 'closed' }));

            expect({ from, status: view.cycle.status }).toEqual({ from, status: 'closed' });
            expect(writes).toHaveLength(1);
        }
    });
});

const execution = (caseId: string, configurationId?: string): Record<string, unknown> => ({ id: `e-${caseId}-${configurationId ?? 0}`, testCaseId: caseId, configurationId });
const EXECUTIONS = `${CYCLE}/executions`;

interface Duplicated {
    created: boolean;
    preview?: boolean;
    original?: { id: string; name: string };
    copy?: { id: string; name: string; status: string };
    caseCount: number;
    configurationCount?: number;
    next?: string;
}

describe('FR-3: duplicate_test_cycle', () => {
    it('[FR-3] AC-3.1 / AC-3.8: the copy has the caller\'s name, the same cases once each, and the original\'s description, dates and owner', async () => {
        const created = { id: 'cy-2', name: 'Payments sprint 14', status: 'planned', iteration: 1 };
        const { client, writes } = fakeWriteClient(
            // a case run in two configurations appears twice, and must be sent once
            { [CYCLE]: ok(cycleRow('completed', 3)), [EXECUTIONS]: ok([execution('t1'), execution('t2'), execution('t1')]) },
            { [CREATE]: ok(created) }
        );

        const view = parse<Duplicated>(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'Payments sprint 14' }));

        expect(view.created).toBe(true);
        expect(view.copy).toMatchObject({ id: 'cy-2', name: 'Payments sprint 14', status: 'planned' });
        expect(view.original).toMatchObject({ id: 'cy-1', name: 'Regression' });
        expect(view.caseCount).toBe(2);
        expect(writes[0]?.body).toEqual({
            name: 'Payments sprint 14',
            description: 'Payments',
            startDate: '2026-11-02T00:00:00.000Z',
            endDate: '2026-11-16T00:00:00.000Z',
            testCaseIds: ['t1', 't2'],
            ownerId: 'u-1',
        });
    });

    it('[FR-3] AC-3.1: the cycle\'s configurations are kept, and are sent only when there is at least one', async () => {
        const withConfigs = { ...cycleRow('planned'), configurationIds: ['cfg-1', 'cfg-2'] };
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(withConfigs), [EXECUTIONS]: ok([execution('t1', 'cfg-1'), execution('t1', 'cfg-2')]) },
            { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) }
        );

        const view = parse<Duplicated>(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' }));

        expect((writes[0]?.body as { configurationIds: string[] }).configurationIds).toEqual(['cfg-1', 'cfg-2']);
        expect(view.configurationCount).toBe(2);
    });

    it('[FR-3] AC-3.1: with no configuration set on the cycle, the ones its executions carry are used (as the web app does)', async () => {
        const noSet = { ...cycleRow('planned'), configurationIds: undefined };
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(noSet), [EXECUTIONS]: ok([execution('t1', 'cfg-9')]) },
            { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) }
        );

        await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' });

        expect((writes[0]?.body as { configurationIds: string[] }).configurationIds).toEqual(['cfg-9']);
    });

    it('[FR-3] AC-3.2: a missing or blank name is refused at the boundary and the tool never invents one', () => {
        expect(duplicateTestCycle.schema.safeParse({ projectId: 'p1', cycleId: 'cy-1' }).success).toBe(false);
        expect(duplicateTestCycle.schema.safeParse({ projectId: 'p1', cycleId: 'cy-1', name: '   ' }).success).toBe(false);
        expect(duplicateTestCycle.schema.safeParse({ projectId: 'p1', cycleId: 'cy-1', name: 'Smoke' }).success).toBe(true);
    });

    it('[FR-3] AC-3.3: a cycle of more than 50 cases is previewed and creates nothing until the count is confirmed', async () => {
        const many = Array.from({ length: 51 }, (_, n) => execution(`t${n}`));
        const reads = { [CYCLE]: ok(cycleRow('planned')), [EXECUTIONS]: ok(many) };

        const preview = fakeWriteClient(reads, {});
        const view = parse<Duplicated>(await duplicateTestCycle.run(preview.client, { projectId: 'p1', cycleId: 'cy-1', name: 'Big' }));
        expect(view).toMatchObject({ created: false, preview: true, caseCount: 51 });
        expect(view.next).toContain('confirmCaseCount: 51');
        expect(preview.writes).toEqual([]);

        const wrong = fakeWriteClient(reads, {});
        await duplicateTestCycle.run(wrong.client, { projectId: 'p1', cycleId: 'cy-1', name: 'Big', confirmCaseCount: 50 });
        expect(wrong.writes).toEqual([]);

        const confirmed = fakeWriteClient(reads, { [CREATE]: ok({ id: 'cy-2', name: 'Big', status: 'planned' }) });
        const done = parse<Duplicated>(await duplicateTestCycle.run(confirmed.client, { projectId: 'p1', cycleId: 'cy-1', name: 'Big', confirmCaseCount: 51 }));
        expect(done.created).toBe(true);
        expect(confirmed.writes).toHaveLength(1);
    });

    it('[FR-3] AC-3.3: exactly 50 cases needs no confirmation', async () => {
        const fifty = Array.from({ length: 50 }, (_, n) => execution(`t${n}`));
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('planned')), [EXECUTIONS]: ok(fifty) },
            { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) }
        );

        const view = parse<Duplicated>(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' }));

        expect(view.created).toBe(true);
        expect(writes).toHaveLength(1);
    });

    it('[FR-3] AC-3.4: a cycle with no cases is refused and nothing is created', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok(cycleRow('planned')), [EXECUTIONS]: ok([]) }, {});

        const text = refusalOf(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' })).text;

        expect(text).toContain('holds no cases');
        expect(text).toContain('No cycle was created');
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.5: the original is never written to and no results are sent with the copy', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('completed')), [EXECUTIONS]: ok([execution('t1')]) },
            { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) }
        );

        await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' });

        expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([CREATE]);
        expect(Object.keys(writes[0]?.body as object)).not.toContain('status');
        expect(Object.keys(writes[0]?.body as object)).not.toContain('iteration');
    });

    it('[FR-3] AC-3.6: a cycle the user cannot see is refused as not found and nothing is created', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: refused(404) }, {});

        const text = refusalOf(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' })).text;

        expect(text).toContain('not_found');
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.7: a closed cycle can be duplicated', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('closed')), [EXECUTIONS]: ok([execution('t1')]) },
            { [CREATE]: ok({ id: 'cy-2', name: 'Rerun', status: 'planned' }) }
        );

        const view = parse<Duplicated>(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'Rerun' }));

        expect(view.created).toBe(true);
        expect(writes).toHaveLength(1);
    });

    it('[FR-4] AC-4.2: a refusal while creating the copy (a Viewer, a 409) reaches the caller as an error', async () => {
        const { client } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('planned')), [EXECUTIONS]: ok([execution('t1')]) },
            { [CREATE]: refused(403) }
        );

        const text = refusalOf(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' })).text;

        expect(text).toContain('refused');
        expect(text).toContain('not an empty result');
    });
});

describe('FR-3 (spec 0.4.0): duplicate only some of a cycle\'s cases', () => {
    const byKey = (key: string): string => `/projects/p1/test-cases/by-key/${key}`;
    const row = (n: number): Record<string, unknown> => ({ id: `t${n}`, key: `K-${n}` });
    const six = Array.from({ length: 6 }, (_, n) => execution(`t${n + 1}`));
    const reads = {
        [CYCLE]: ok(cycleRow('completed')),
        [EXECUTIONS]: ok(six),
        ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [byKey(`K-${i + 1}`), ok(row(i + 1))])),
        [byKey('K-99')]: refused(404),
    };

    it('[FR-3] AC-3.9: with keys, the copy holds only those cases of the original and reports keys that are not in it', async () => {
        const { client, writes } = fakeWriteClient(reads, { [CREATE]: ok({ id: 'cy-2', name: 'Rerun 3', status: 'planned' }) });

        const view = parse<Duplicated & { notInCycle: string[]; notFound: string[] }>(
            await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'Rerun 3', testCaseKeys: ['K-2', 'K-4', 'K-6', 'K-8', 'K-99'] })
        );

        expect(view.caseCount).toBe(3);
        expect(view.notInCycle).toEqual(['K-8']);
        expect(view.notFound).toEqual(['K-99']);
        expect((writes[0]?.body as { testCaseIds: string[] }).testCaseIds).toEqual(['t2', 't4', 't6']);
    });

    it('[FR-3] AC-3.10: when none of the keys is in the original nothing is created; with no keys every case is copied', async () => {
        const none = fakeWriteClient(reads, {});
        const text = refusalOf(await duplicateTestCycle.run(none.client, { projectId: 'p1', cycleId: 'cy-1', name: 'x', testCaseKeys: ['K-8', 'K-99'] })).text;
        expect(text).toContain('None of the given keys');
        expect(text).toContain('No cycle was created');
        expect(none.writes).toEqual([]);

        const all = fakeWriteClient(reads, { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) });
        const view = parse<Duplicated>(await duplicateTestCycle.run(all.client, { projectId: 'p1', cycleId: 'cy-1', name: 'x' }));
        expect(view.caseCount).toBe(6);
    });

    it('[FR-3] AC-3.11: the preview threshold counts the cases the copy would hold, not the original\'s', async () => {
        const many = Array.from({ length: 80 }, (_, n) => execution(`t${n + 1}`));
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycleRow('planned')), [EXECUTIONS]: ok(many), [byKey('K-1')]: ok(row(1)), [byKey('K-2')]: ok(row(2)) },
            { [CREATE]: ok({ id: 'cy-2', name: 'x', status: 'planned' }) }
        );

        const view = parse<Duplicated>(await duplicateTestCycle.run(client, { projectId: 'p1', cycleId: 'cy-1', name: 'x', testCaseKeys: ['K-1', 'K-2'] }));

        expect(view.created).toBe(true);
        expect(view.caseCount).toBe(2);
        expect(writes).toHaveLength(1);
    });

    it('[FR-3] AC-3.9: a key list of more than 100 is refused at the boundary', () => {
        const keys = Array.from({ length: 101 }, (_, i) => `K-${i}`);
        expect(duplicateTestCycle.schema.safeParse({ projectId: 'p', cycleId: 'c', name: 'x', testCaseKeys: keys }).success).toBe(false);
    });
});

describe('FR-4: both are write tools that change one thing and delete nothing', () => {
    it('[FR-4] AC-4.4 / AC-7.3: descriptions say they change QC-Link, and neither names a delete', () => {
        for (const tool of [updateTestCycleStatus, duplicateTestCycle]) {
            expect(tool.description, tool.name).toMatch(/^CHANGES QC-LINK:/);
            expect(tool.name).not.toMatch(/delete|remove|destroy|purge/i);
            expect(Object.keys(tool.schema.shape).join(' ')).not.toMatch(/delete|remove|purge/i);
        }
    });
});
