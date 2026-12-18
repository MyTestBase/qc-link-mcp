import { describe, it, expect } from 'vitest';
import { recordTestResults } from './resultWrites.js';
import { listTestCycles } from './testCycles.js';
import { listIssues } from './issues.js';
import { listRequirements } from './requirements.js';
import { fakeClient, ok, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { supportsFeature, missingFeatures, NEWEST_USED_CONTRACT, CONTRACT_FEATURES } from '../client/version.js';

/** Feature 144 FR-1, FR-4, FR-5, FR-6 — blocked results, cycle filters, server filters, contract table. */
const CYCLE = '/projects/p1/test-cycles/cy-1';
const RESULTS = 'POST /projects/p1/test-cycles/cy-1/results';
const cycle = { id: 'cy-1', status: 'open', passedCount: 1, failedCount: 0, skippedCount: 0, blockedCount: 1, notExecutedCount: 0, disagreeingCount: 0 };

interface Recorded {
    sent: number; notSent: number; partial: boolean; outcomes: Record<string, number>;
    results: Array<{ index: number; outcome: string; code?: string; supersededExecutionId?: string; existingStatus?: string; sentStatus?: string }>;
    cycleCounts: Record<string, number>;
}

describe('FR-1: blocked results (contract 2.30)', () => {
    it('[FR-1] AC-1.1 / AC-1.3 / AC-1.4: blocked is sent, updated says which attempt it replaced, and the cycle counts include blocked', async () => {
        const { client, writes } = fakeWriteClient(
            { [CYCLE]: ok(cycle) },
            { [RESULTS]: ok({ success: true, data: { results: [{ index: 0, outcome: 'updated', matches: [{ testCaseKey: 'A-1', executionId: 'ex-new', outcome: 'updated', supersededExecutionId: 'ex-old', existingStatus: 'pass', sentStatus: 'blocked' }] }, { index: 1, outcome: 'recorded' }] } }) },
            '2.30'
        );
        const view = parse<Recorded>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'BLOCKED', notes: 'env down' }, { testCaseKey: 'A-2', status: 'pass' }] }));
        expect((writes[0]?.body as { results: Array<{ status: string }> }).results[0]?.status).toBe('blocked');
        expect(view.results[0]).toMatchObject({ outcome: 'updated', executionId: 'ex-new', supersededExecutionId: 'ex-old', existingStatus: 'pass', sentStatus: 'blocked' });
        expect(view.cycleCounts).toMatchObject({ blocked: 1, pass: 1 });
        expect(view.partial).toBe(false);
    });

    it('[FR-1] AC-1.2: on a QC-Link below 2.30 a blocked result is refused locally naming the contract; other results still go', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok({ ...cycle, blockedCount: undefined }) }, { [RESULTS]: ok({ data: { results: [{ index: 0, outcome: 'recorded' }] } }) }, '2.29');
        const view = parse<Recorded>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'blocked' }, { testCaseKey: 'A-2', status: 'pass' }] }));
        expect((writes[0]?.body as { results: unknown[] }).results).toHaveLength(1);
        expect(view.notSent).toBe(1);
        expect(JSON.stringify(view.results[0])).toContain('2.30');
        expect(view.cycleCounts).not.toHaveProperty('blocked');
    });

    it('[FR-1] AC-1.3: a reused clientResultId with a different status is a conflict, reported as a problem', async () => {
        const { client } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [RESULTS]: ok({ data: { results: [{ index: 0, outcome: 'conflict', code: 'CONFLICT_RESULT' }, { index: 1, outcome: 'duplicate' }] } }) }, '2.30');
        const view = parse<Recorded>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'fail', clientResultId: 'r1' }, { testCaseKey: 'A-2', status: 'pass' }] }));
        expect(view.partial).toBe(true);
        expect(view.outcomes).toEqual({ conflict: 1, duplicate: 1 });
    });

    it('[FR-1] AC-1.5: a closed cycle is still refused before anything is sent', async () => {
        const { client, writes } = fakeWriteClient({ [CYCLE]: ok({ ...cycle, status: 'closed' }) }, {}, '2.30');
        expect(refusalOf(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'blocked' }] })).text).toContain('closed');
        expect(writes).toEqual([]);
    });
});

describe('FR-1: the match detail is read from where QC-Link puts it', () => {
    it('[FR-1] AC-1.3: a single `match` object (as the contract text words it) is read too', async () => {
        const { client } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [RESULTS]: ok({ data: { results: [{ index: 0, outcome: 'updated', match: { supersededExecutionId: 'ex-old', existingStatus: 'pass', sentStatus: 'blocked' } }] } }) }, '2.30');
        const view = parse<Recorded>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'blocked' }] }));
        expect(view.results[0]).toMatchObject({ supersededExecutionId: 'ex-old' });
    });

    it('[FR-1] AC-1.3: several matches are kept as a list, not reduced to the first', async () => {
        const matches = [{ testCaseKey: 'A-1', executionId: 'e1', supersededExecutionId: 's1' }, { testCaseKey: 'A-1', executionId: 'e2', supersededExecutionId: 's2' }];
        const { client } = fakeWriteClient({ [CYCLE]: ok(cycle) }, { [RESULTS]: ok({ data: { results: [{ index: 0, outcome: 'updated', matches }] } }) }, '2.30');
        const view = parse<Recorded & { results: Array<{ matches?: unknown[] }> }>(await recordTestResults.run(client, { projectId: 'p1', cycleId: 'cy-1', results: [{ testCaseKey: 'A-1', status: 'blocked' }] }));
        expect(view.results[0]?.matches).toHaveLength(2);
    });
});

describe('FR-4: list_test_cycles filters and fields', () => {
    const PATH = '/projects/p1/test-cycles';
    it('[FR-4] AC-4.3 / AC-4.4: plan, build and milestone are sent to QC-Link, and the plan, build and blocked count are shown', async () => {
        const row = { id: 'cy1', name: 'Smoke', status: 'open', planId: 'pl1', plan: { id: 'pl1', name: 'R12', state: 'active', x: 1 }, buildId: 'b1', build: { id: 'b1', name: '1.2.3', isOpen: true }, blockedCount: 2 };
        const { client, calls } = fakeClient({ [PATH]: ok({ data: [row], total: 1 }) }, '2.42');
        const view = parse<{ items: Array<Record<string, unknown>> }>(await listTestCycles.run(client, { projectId: 'p1', planId: 'pl1', buildId: 'b1', milestoneId: 'm1' }));
        expect(calls[0]?.query).toMatchObject({ planId: 'pl1', buildId: 'b1', milestoneId: 'm1' });
        expect(view.items[0]).toMatchObject({ planId: 'pl1', plan: { name: 'R12' }, build: { name: '1.2.3' }, blockedCount: 2 });
        expect(JSON.stringify(view)).not.toContain('"x"');
    });

    it('[FR-4] AC-4.3: each filter is refused by name below its contract and nothing is requested', async () => {
        for (const [arg, version, needs] of [['planId', '2.35', '2.36'], ['buildId', '2.37', '2.38'], ['milestoneId', '2.41', '2.42']] as const) {
            const { client, calls } = fakeClient({}, version);
            expect(refusalOf(await listTestCycles.run(client, { projectId: 'p1', [arg]: 'x' })).text).toContain(needs);
            expect(calls).toEqual([]);
        }
    });

    it('[NFR-3] without the new filters nothing new is sent', async () => {
        const { client, calls } = fakeClient({ [PATH]: ok({ data: [], total: 0 }) }, '2.28');
        await listTestCycles.run(client, { projectId: 'p1' });
        expect(Object.keys(calls[0]?.query ?? {}).filter((k) => calls[0]?.query[k] !== undefined).sort()).toEqual(['limit', 'page']);
    });
});

describe('FR-5: server-side filters and sort (contract 2.47)', () => {
    it('[FR-5] AC-5.1 / AC-5.2: issue severity and sort are sent to QC-Link', async () => {
        const { client, calls } = fakeClient({ '/issues': ok({ data: [], meta: { total: 0 } }) }, '2.47');
        await listIssues.run(client, { projectId: 'p1', severity: 'high', sortBy: 'priority', sortOrder: 'desc' });
        expect(calls[0]?.query).toMatchObject({ severity: 'high', sortBy: 'priority', sortOrder: 'desc', projectId: 'p1' });
    });

    it('[FR-5] AC-5.1 / AC-5.2: every requirement filter is sent, statuses as a comma list', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/requirements': ok({ data: [], meta: { total: 0 } }) }, '2.47');
        await listRequirements.run(client, { projectId: 'p1', status: ['todo', 'in_progress', 'todo'], priority: 'P0', type: 'story', severity: 'critical', assignedToId: 'u1', underFolderId: 'f1', githubIssue: '12', sortBy: 'priority', sortOrder: 'asc' });
        expect(calls[0]?.query).toMatchObject({ status: 'todo,in_progress', priority: 'P0', type: 'story', severity: 'critical', assignedToId: 'u1', underFolderId: 'f1', githubIssue: '12', sortBy: 'priority', sortOrder: 'asc' });
    });

    it('[FR-5] AC-5.3: below 2.47 a call using a new filter is refused by name; calls without them behave as today', async () => {
        const issues = fakeClient({ '/issues': ok({ data: [], meta: { total: 0 } }) }, '2.46');
        expect(refusalOf(await listIssues.run(issues.client, { projectId: 'p1', severity: 'low' })).text).toContain('2.47');
        expect(issues.calls).toEqual([]);
        await listIssues.run(issues.client, { projectId: 'p1' });
        expect(issues.calls).toHaveLength(1);
        const reqs = fakeClient({ '/projects/p1/requirements': ok({ data: [], meta: { total: 0 } }) }, '2.46');
        expect(refusalOf(await listRequirements.run(reqs.client, { projectId: 'p1', priority: 'P1' })).text).toContain('priority');
        expect(reqs.calls).toEqual([]);
        await listRequirements.run(reqs.client, { projectId: 'p1' });
        expect(reqs.calls).toHaveLength(1);
    });
});

describe('FR-6: the contract table', () => {
    it('[FR-6] AC-6.1: each new capability turns on at its contract and not before; the newest used contract is the one named by NEWEST_USED_CONTRACT', () => {
        expect(NEWEST_USED_CONTRACT).toBe('2.50');
        const expected = { resultBlocked: '2.30', executionHistory: '2.31', testPlans: '2.36', buildFilters: '2.38', planRollup: '2.40', milestoneTesting: '2.42', listServerFilters: '2.47' } as const;
        for (const [feature, version] of Object.entries(expected) as Array<[keyof typeof expected, string]>) {
            expect(CONTRACT_FEATURES[feature]).toBe(version);
            const [major, minor] = version.split('.').map(Number) as [number, number];
            expect(supportsFeature(`${major}.${minor - 1}`, feature)).toBe(false);
            expect(supportsFeature(version, feature)).toBe(true);
            expect(supportsFeature('2.48', feature)).toBe(true);
        }
    });

    it('[NFR-3] a QC-Link on 2.28 starts exactly as before: none of the new capabilities is listed as unavailable', () => {
        expect(missingFeatures('2.28')).toEqual([]);
    });
});
