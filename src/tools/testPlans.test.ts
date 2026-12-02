import { describe, it, expect } from 'vitest';
import { listTestPlans, getTestPlan } from './testPlans.js';
import { getMilestoneTesting } from './milestoneTesting.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/** Feature 144 FR-3 / FR-4 — shapes from backend contracts 2.36, 2.40 and 2.42. */
const PLANS = '/projects/p1/test-plans';
const PLAN = '/projects/p1/test-plans/pl1';
const planRow = { id: 'pl1', projectId: 'p1', name: 'Release 12', state: 'active', milestoneId: 'm1', milestone: { id: 'm1', title: 'R12', state: 'open' }, cycleCount: 3, openCycleCount: 2, buildCount: 1, scopeCount: 40, lastActivityAt: '2026-11-20T00:00:00Z', createdBy: { id: 'u1' } };
const headline = { units: 40, executed: 30, notExecuted: 10, passed: 25, failed: 3, skipped: 1, blocked: 1, completionPercentage: 75 };
const planDetail = { ...planRow, description: 'R12 testing', entryCriteria: 'build green', exitCriteria: 'no P0 open', cycles: [{ id: 'cy1', name: 'Smoke', status: 'open', passedCount: 5, failedCount: 1, skippedCount: 0, blockedCount: 1, notExecutedCount: 3, totalTestCases: 10, completionPercentage: 70, build: { id: 'b1', name: '1.2.3', isOpen: true } }], builds: [{ id: 'b1', name: '1.2.3', isOpen: true, cycleIds: ['cy1'] }] };

interface Page { items: Array<Record<string, unknown>>; total: number }

describe('FR-3: list_test_plans', () => {
    it('[FR-3] AC-3.1: plans are listed with cycle counts, narrowed by state, search and milestone at QC-Link', async () => {
        const { client, calls } = fakeClient({ [PLANS]: ok({ success: true, data: [planRow], meta: { total: 1 } }) }, '2.36');
        const view = parse<Page>(await listTestPlans.run(client, { projectId: 'p1', state: 'all', search: 'rel', milestoneId: 'm1' }));
        expect(calls[0]?.query).toMatchObject({ state: 'all', search: 'rel', milestoneId: 'm1' });
        expect(view.total).toBe(1);
        expect(view.items[0]).toMatchObject({ id: 'pl1', name: 'Release 12', cycleCount: 3, openCycleCount: 2, scopeCount: 40 });
        expect(JSON.stringify(view)).not.toContain('createdBy');
    });

    it('[FR-3] AC-3.6: below contract 2.36 it is refused by name and nothing is requested', async () => {
        const { client, calls } = fakeClient({}, '2.35');
        expect(refusalOf(await listTestPlans.run(client, { projectId: 'p1' })).text).toContain('2.36');
        expect(calls).toEqual([]);
    });
});

describe('FR-3: get_test_plan', () => {
    it('[FR-3] AC-3.2: the plan comes with its criteria, cycles and builds, in one request', async () => {
        const { client, calls } = fakeClient({ [PLAN]: ok({ success: true, data: planDetail }) }, '2.36');
        const view = parse<{ plan: Record<string, unknown> }>(await getTestPlan.run(client, { projectId: 'p1', planId: 'pl1' }));
        expect(calls).toHaveLength(1);
        expect(view.plan).toMatchObject({ name: 'Release 12', entryCriteria: 'build green', exitCriteria: 'no P0 open' });
        expect((view.plan.cycles as Array<Record<string, unknown>>)[0]).toMatchObject({ name: 'Smoke', blocked: 1, completionPercentage: 70 });
    });

    it('[FR-3] AC-3.3: include rollup adds the headline and per-cycle figures (two requests)', async () => {
        const rollup = { rule: 'each case once by latest result', computedAt: '2026-11-21T00:00:00Z', headline, perCycle: [{ cycleId: 'cy1', blockedCount: 1 }], perBuild: [], sources: { manualOnly: 30 }, scope: null };
        const { client, calls } = fakeClient({ [PLAN]: ok({ data: planDetail }), [`${PLAN}/rollup`]: ok({ data: rollup }) }, '2.40');
        const view = parse<{ rollup: { headline: Record<string, number> } }>(await getTestPlan.run(client, { projectId: 'p1', planId: 'pl1', include: ['rollup'] }));
        expect(calls.map((c) => c.path)).toEqual([PLAN, `${PLAN}/rollup`]);
        expect(view.rollup.headline).toEqual(headline);
    });

    it('[FR-3] AC-3.4: scope and units are paged and units narrow by scope and status', async () => {
        const scopeRow = { id: 's1', testCase: { id: 'tc1', key: 'TC-1', title: 'Login', folderId: 'f' }, configuration: null, addedAt: '2026-11-01', addedBy: { id: 'u' } };
        const unit = { testCase: { id: 'tc1', key: 'TC-1', title: 'Login' }, verdict: 'fail', resultAt: '2026-11-20', decidedBy: { cycleId: 'cy1', cycleName: 'Smoke', buildId: 'b1', buildName: '1.2.3' }, executor: { userId: 'u1', name: 'Quinn', matched: true }, source: 'manual', inScope: true };
        const { client, calls } = fakeClient({ [PLAN]: ok({ data: planDetail }), [`${PLAN}/scope`]: ok({ data: [scopeRow], meta: { total: 1 } }), [`${PLAN}/units`]: ok({ data: [unit], meta: { total: 1 } }) }, '2.40');
        const view = parse<{ scope: Page; units: Page }>(await getTestPlan.run(client, { projectId: 'p1', planId: 'pl1', include: ['scope', 'units'], unitScope: 'in', unitStatus: 'fail,blocked', page: 1, pageSize: 10 }));
        expect(calls[2]?.query).toMatchObject({ scope: 'in', status: 'fail,blocked', limit: 10 });
        expect(view.scope.items[0]).toMatchObject({ testCase: { key: 'TC-1' } });
        expect(view.units.items[0]).toMatchObject({ verdict: 'fail', decidedBy: { cycleName: 'Smoke' }, executor: { name: 'Quinn', matched: true } });
        expect(JSON.stringify(view)).not.toContain('addedBy');
    });

    it('[FR-3] AC-3.6: include needs 2.40 and is refused by name on 2.36; the plan alone still works', async () => {
        const { client, calls } = fakeClient({}, '2.36');
        expect(refusalOf(await getTestPlan.run(client, { projectId: 'p1', planId: 'pl1', include: ['rollup'] })).text).toContain('2.40');
        expect(calls).toEqual([]);
    });

    it('[FR-3] unit filters without units are refused, not ignored', async () => {
        const { client, calls } = fakeClient({}, '2.40');
        expect(refusalOf(await getTestPlan.run(client, { projectId: 'p1', planId: 'pl1', include: ['rollup'], unitScope: 'in' })).text).toContain('"units"');
        expect(calls).toEqual([]);
    });

    it('[FR-3] AC-3.5: a plan of another project is reported not found, and a refused section is not left out', async () => {
        const gone = fakeClient({ [PLAN]: refused(404, 'Test plan not found') }, '2.40');
        expect(refusalOf(await getTestPlan.run(gone.client, { projectId: 'p1', planId: 'pl1' })).text).toContain('not_found');
        const half = fakeClient({ [PLAN]: ok({ data: planDetail }), [`${PLAN}/rollup`]: refused(403) }, '2.40');
        expect(refusalOf(await getTestPlan.run(half.client, { projectId: 'p1', planId: 'pl1', include: ['rollup'] })).text).toContain('not an empty result');
    });
});

describe('FR-4: get_milestone_testing', () => {
    const PATH = '/projects/p1/milestones/m1/testing';
    it('[FR-4] AC-4.1: plans with headline figures and cycles with counts are returned', async () => {
        const data = { milestone: { id: 'm1', title: 'R12', state: 'open', dueOn: '2026-12-15', githubMilestoneUrl: 'https://x' }, rule: 'latest result', plans: [{ id: 'pl1', name: 'Release 12', state: 'active', cycleCount: 3, headline }], cycles: [{ id: 'cy9', name: 'Hotfix', status: 'open', planId: null, plan: null, totalTestCases: 4, passedCount: 2, failedCount: 1, skippedCount: 0, blockedCount: 1, notExecutedCount: 0, completionPercentage: 100 }] };
        const { client } = fakeClient({ [PATH]: ok({ success: true, data }) }, '2.42');
        const view = parse<{ milestone: Record<string, unknown>; plans: Array<Record<string, unknown>>; cycles: Array<Record<string, unknown>> }>(await getMilestoneTesting.run(client, { projectId: 'p1', milestoneId: 'm1' }));
        expect(view.milestone).toMatchObject({ title: 'R12', state: 'open' });
        expect(JSON.stringify(view)).not.toContain('githubMilestoneUrl');
        expect(view.plans[0]).toMatchObject({ name: 'Release 12', headline: { passed: 25, blocked: 1 } });
        expect(view.cycles[0]).toMatchObject({ name: 'Hotfix', blocked: 1 });
    });

    it('[FR-4] AC-4.2: nothing linked is empty lists, an unknown milestone is refused as not found', async () => {
        const empty = fakeClient({ [PATH]: ok({ data: { milestone: { id: 'm1', title: 'R13', state: 'open' }, rule: 'r', plans: [], cycles: [] } }) }, '2.42');
        expect(parse<{ plans: unknown[]; cycles: unknown[] }>(await getMilestoneTesting.run(empty.client, { projectId: 'p1', milestoneId: 'm1' }))).toMatchObject({ plans: [], cycles: [] });
        const gone = fakeClient({ [PATH]: refused(404, 'Milestone not found') }, '2.42');
        expect(refusalOf(await getMilestoneTesting.run(gone.client, { projectId: 'p1', milestoneId: 'm1' })).text).toContain('not_found');
    });

    it('[FR-4] below contract 2.42 it is refused by name', async () => {
        const { client, calls } = fakeClient({}, '2.41');
        expect(refusalOf(await getMilestoneTesting.run(client, { projectId: 'p1', milestoneId: 'm1' })).text).toContain('2.42');
        expect(calls).toEqual([]);
    });
});
