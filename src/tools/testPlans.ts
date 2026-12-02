import { z } from 'zod';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { toPlanDetail, toPlanSummary, toRollup, toScopeRow, toUnitRow } from '../mappers/history.js';
import { buildPage, boundResponse, normalisePageRequest } from '../mappers/paging.js';
import { describeFeature } from '../client/version.js';
import { renderPage, getPaged, unsupported } from './helpers.js';
import { defineTool, refusal } from './types.js';

/**
 * Feature 144 FR-3 — test plans: an optional container that groups one release's cycles, with a
 * rolled-up status that counts each case once by its most recent result. Reads only.
 */
export const listTestPlans = defineTool({
    name: 'list_test_plans',
    description:
        'List a project\'s test plans — each groups the test cycles of one release — with the number of cycles, builds and scoped cases and when it last changed. Active plans by default; state "retired" or "all" for others. Narrow by search (name) or milestoneId. Use when asked what plans exist or to find a plan id; read one with get_test_plan. Needs QC-Link API contract 2.36 or newer; refused by name on an older QC-Link.',
    schema: z.object({
        projectId: z.string().min(1),
        state: z.enum(['active', 'retired', 'all']).optional().describe('Default active.'),
        search: z.string().trim().min(1).max(100).optional().describe('Only plans whose name contains this text, case-insensitive.'),
        milestoneId: z.string().min(1).optional().describe('Only plans that name this milestone.'),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        if (!client.supports('testPlans')) {
            return unsupported(`This QC-Link has no test plans (${describeFeature('testPlans')}). List test cycles with list_test_cycles instead.`);
        }
        return renderPage(
            await getPaged(client, `/projects/${args.projectId}/test-plans`, args.page, args.pageSize, {
                state: args.state,
                search: args.search,
                milestoneId: args.milestoneId,
            }),
            toPlanSummary,
            args.page,
            args.pageSize
        );
    },
});

const SECTIONS = ['rollup', 'scope', 'units'] as const;

export const getTestPlan = defineTool({
    name: 'get_test_plan',
    description:
        'Read one test plan: its description, entry and exit criteria, its cycles with their counts, and its builds. Add include ["rollup"] for the plan\'s overall status — passed, failed, skipped, blocked and not-run counts that count each case once by its most recent result across the plan\'s cycles, with per-cycle and per-build figures — "scope" for the cases the plan covers, and "units" for every case-and-configuration with its verdict, who decided it and from which cycle (scope and units are paged by page and pageSize; narrow units with unitScope "in", "out" or "notRun" and unitStatus). Use for "how is release X going". The include options need QC-Link API contract 2.40 or newer; the plan itself 2.36; refused by name on an older QC-Link.',
    schema: z.object({
        projectId: z.string().min(1),
        planId: z.string().min(1),
        include: z.array(z.enum(SECTIONS)).max(3).optional().describe('Extra sections: rollup, scope, units.'),
        unitScope: z.enum(['in', 'out', 'notRun']).optional().describe('With "units": only units in scope, outside it, or in scope but not run.'),
        unitStatus: z.string().trim().min(1).max(100).optional().describe('With "units": a comma list of result values to keep, such as "fail,blocked".'),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        if (!client.supports('testPlans')) {
            return unsupported(`This QC-Link has no test plans (${describeFeature('testPlans')}). Read a cycle with get_test_cycle instead.`);
        }
        const include = [...new Set(args.include ?? [])];
        if (include.length > 0 && !client.supports('planRollup')) {
            return unsupported(`This QC-Link cannot give a plan's rollup, scope or units (${describeFeature('planRollup')}). Call get_test_plan without include for the plan and its cycles' counts.`);
        }
        if ((args.unitScope !== undefined || args.unitStatus !== undefined) && !include.includes('units')) {
            return unsupported('unitScope and unitStatus narrow the "units" section; add "units" to include to use them.');
        }

        const base = `/projects/${args.projectId}/test-plans/${args.planId}`;
        const plan = await client.get(base);
        if (!plan.ok) return refusal(plan.failure);
        const out: Record<string, unknown> = { plan: toPlanDetail(unwrap(plan.data)) };

        for (const section of include) {
            // A section QC-Link refuses is surfaced, not left out: a plan without its rollup must not read as a plan with none.
            if (section === 'rollup') {
                const rollup = await client.get(`${base}/rollup`);
                if (!rollup.ok) return refusal(rollup.failure);
                out.rollup = toRollup(unwrap(rollup.data));
            } else {
                const extra = section === 'units' ? { scope: args.unitScope, status: args.unitStatus } : {};
                const page = await getPaged(client, `${base}/${section}`, args.page, args.pageSize, extra);
                if (!page.ok) return refusal(page.failure);
                const request = normalisePageRequest(args.page, args.pageSize);
                const { items, total } = unwrapCollection(page.data);
                out[section] = buildPage(items.map(section === 'scope' ? toScopeRow : toUnitRow), total, request);
            }
        }
        return boundResponse(JSON.stringify(out, null, 2));
    },
});
