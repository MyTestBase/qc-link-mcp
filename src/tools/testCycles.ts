import { z } from 'zod';
import { cycleTotals, toCycleSummary, toExecutionSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { renderPage, getPaged, unsupported } from './helpers.js';
import { describeFeature } from '../client/version.js';
import { refusal, defineTool } from './types.js';
import { boundResponse, buildPage, normalisePageRequest } from '../mappers/paging.js';

export const listTestCycles = defineTool({
    name: 'list_test_cycles',
    description:
        'List a project\'s test cycles — the planned or completed rounds of testing, each with its plan, build and blocked count where QC-Link gives them. Use when asked what testing has been run, or to find a cycle id. planId (a plan id, or "none"), buildId and milestoneId narrow the list (contracts 2.36, 2.38 and 2.42; each refused by name on an older QC-Link). excludeClosed: true leaves closed cycles out of the list and its total (QC-Link API contract 2.22+; refused by name on an older QC-Link); leave it out to list every cycle, closed ones included.',
    schema: z.object({
        projectId: z.string().min(1),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
        excludeClosed: z.boolean().optional().describe('Leave closed cycles out of the list and the total (QC-Link API contract 2.22+). Absent or false lists every cycle.'),
        planId: z.string().min(1).optional().describe('Only cycles in this test plan, or "none" for cycles in no plan (contract 2.36+).'),
        buildId: z.string().min(1).optional().describe('Only cycles of this build (contract 2.38+).'),
        milestoneId: z.string().min(1).optional().describe('Only cycles linked to this milestone themselves (contract 2.42+).'),
    }),
    run: async (client, args) => {
        // FR-8: a new input an older QC-Link would silently ignore is refused by name (134 TD-1).
        if (args.excludeClosed === true && !client.supports('cycleExcludeClosed')) {
            return unsupported(`This QC-Link cannot leave closed cycles out of the list (excludeClosed; ${describeFeature('cycleExcludeClosed')}). List the cycles and skip the ones whose status is closed.`);
        }
        // Feature 144 FR-4: a filter an older QC-Link would ignore is refused by name, never dropped.
        if (args.planId !== undefined && !client.supports('testPlans')) {
            return unsupported(`This QC-Link cannot list cycles by plan (planId; ${describeFeature('testPlans')}).`);
        }
        if (args.buildId !== undefined && !client.supports('buildFilters')) {
            return unsupported(`This QC-Link cannot list cycles by build (buildId; ${describeFeature('buildFilters')}).`);
        }
        if (args.milestoneId !== undefined && !client.supports('milestoneTesting')) {
            return unsupported(`This QC-Link cannot list cycles by milestone (milestoneId; ${describeFeature('milestoneTesting')}).`);
        }
        const answer = await getPaged(client, `/projects/${args.projectId}/test-cycles`, args.page, args.pageSize, {
            ...(args.excludeClosed === true ? { excludeClosed: 'true' } : {}),
            planId: args.planId,
            buildId: args.buildId,
            milestoneId: args.milestoneId,
        });
        if (args.excludeClosed !== true) return renderPage(answer, toCycleSummary, args.page, args.pageSize);
        if (!answer.ok) return refusal(answer.failure);
        const request = normalisePageRequest(args.page, args.pageSize);
        const { items, total } = unwrapCollection(answer.data);
        return boundResponse(
            JSON.stringify(
                {
                    ...buildPage(items.map(toCycleSummary), total, request),
                    closedLeftOut: true,
                    note: 'Closed cycles were left out (excludeClosed). The total counts only the cycles listed here, so an empty list means no open cycles, not no cycles.',
                },
                null,
                2
            )
        );
    },
});

export const getTestCycle = defineTool({
    name: 'get_test_cycle',
    description:
        'Read one test cycle: its details, its counts by result (QC-Link\'s own totals, in which each case counts once, and how many cases have disagreeing manual and automated results), and a page of the executions with the result recorded for each case. Use when asked how a round of testing went, or what failed.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        const cycle = await client.get(`/projects/${args.projectId}/test-cycles/${args.cycleId}`);
        if (!cycle.ok) return refusal(cycle.failure);

        // QC-Link returns every execution in the cycle at once and ignores paging, so nothing is
        // gained by asking for a page — the page is cut below, after counting.
        const executions = await client.get(`/projects/${args.projectId}/test-cycles/${args.cycleId}/executions`);
        // A refused execution list is surfaced, not swallowed — the cycle details alone would look
        // like a cycle with no executions, which is the misreading hard rule 5 exists to prevent.
        if (!executions.ok) return refusal(executions.failure);

        const { items, total } = unwrapCollection(executions.data);
        const mapped = items.map(toExecutionSummary);

        // Counted over every execution QC-Link returned, and said whether that is all of them — a
        // count over one page presented as the cycle's totals would be quietly wrong on any cycle
        // bigger than a page (AC-6.3).
        const totals = cycleTotals(unwrap(cycle.data));
        const counts: Record<string, number> = {};
        if (!totals) {
            for (const execution of mapped) {
                const key = String(execution.effectiveStatus ?? execution.result ?? 'not_run');
                counts[key] = (counts[key] ?? 0) + 1;
            }
        }

        const request = normalisePageRequest(args.page, args.pageSize);
        const start = (request.page - 1) * request.pageSize;
        const shown = mapped.slice(start, start + request.pageSize);
        const page = buildPage(shown, total, request);

        return boundResponse(
            JSON.stringify(
                {
                    cycle: toCycleSummary(unwrap(cycle.data)),
                    executionsTotal: total,
                    resultCounts: totals?.counts ?? counts,
                    // `cycle_totals`: QC-Link's own figures, a case counted once. `execution_rows`: a tally of
                    // the rows returned, which can count a case twice - only used when the cycle reports no totals.
                    countsBasis: totals ? 'cycle_totals' : 'execution_rows',
                    ...(totals?.disagreeingCases !== undefined ? { disagreeingCases: totals.disagreeingCases } : {}),
                    countsCoverAllExecutions: mapped.length === total,
                    executionsShown: shown.length,
                    page: page.page,
                    pageSize: page.pageSize,
                    hasMore: page.hasMore,
                    more: page.more,
                    executions: shown,
                },
                null,
                2
            )
        );
    },
});
