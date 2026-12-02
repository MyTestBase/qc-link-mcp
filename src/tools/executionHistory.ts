import { z } from 'zod';
import { toAttempt, toChangeEntry } from '../mappers/history.js';
import { describeFeature } from '../client/version.js';
import { renderPage, getPaged, unsupported } from './helpers.js';
import { defineTool, invalidArguments } from './types.js';

const RESULTS = ['not_executed', 'pass', 'fail', 'skipped', 'blocked'] as const;

/**
 * Feature 144 FR-2 — what happened to a case: every attempt in a cycle, or every recorded execution
 * across cycles. Reads only; removed attempts (a Project Admin audit option) are never asked for.
 */
export const getExecutionHistory = defineTool({
    name: 'get_execution_history',
    description:
        'Read the history of a test case\'s results, newest first, each with the cycle, result, who ran it, when and how it was recorded, and whether it is the attempt that counts. Two ways to ask: (1) give testCaseId for every recorded execution of that case across the project\'s cycles, optionally narrowed by result, cycle, configuration, tester, currentOnly, and (QC-Link API contract 2.38+) planId or buildId; or (2) give cycleId and executionId (any execution id of the case in that cycle) for every attempt of that case in that cycle, and set view to "changes" for the change log of that one attempt (what changed, by whom, before and after). Use for "how has this case done over time", "who ran it last", "is this failure new". Needs QC-Link API contract 2.31 or newer; refused by name on an older QC-Link. Paged, at most 100 per page.',
    schema: z.object({
        projectId: z.string().min(1),
        testCaseId: z.string().min(1).optional().describe('The test case, for its executions across cycles.'),
        cycleId: z.string().min(1).optional().describe('With executionId: the cycle holding the attempts. With testCaseId: only executions in this cycle.'),
        executionId: z.string().min(1).optional().describe('Any execution id of the case in the cycle; reads that case\'s attempts there.'),
        view: z.enum(['attempts', 'changes']).optional().describe('With executionId: "attempts" (default) lists the attempts; "changes" gives the change log of this one execution.'),
        result: z.enum(RESULTS).optional().describe('With testCaseId: only executions with this result.'),
        configurationId: z.string().min(1).optional(),
        testerId: z.string().min(1).optional().describe('With testCaseId: only executions recorded by this user id.'),
        currentOnly: z.boolean().optional().describe('With testCaseId: only the attempts that currently count.'),
        planId: z.string().min(1).optional().describe('With testCaseId: only cycles in this plan, or "none" for cycles in no plan (contract 2.38+).'),
        buildId: z.string().min(1).optional().describe('With testCaseId: only cycles of this build (contract 2.38+).'),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        if (!client.supports('executionHistory')) {
            return unsupported(`This QC-Link cannot read execution history (${describeFeature('executionHistory')}). Read a cycle with get_test_cycle for its current results.`);
        }
        const byCase = args.testCaseId !== undefined;
        const byExecution = args.executionId !== undefined;
        if (byCase === byExecution) {
            return invalidArguments('Give either testCaseId (a case across cycles) or cycleId with executionId (the attempts in one cycle), not both and not neither.');
        }

        if (byExecution) {
            if (args.cycleId === undefined) return invalidArguments('executionId needs cycleId, the cycle that holds it.');
            const stray = ['result', 'configurationId', 'testerId', 'currentOnly', 'planId', 'buildId'].filter((k) => (args as Record<string, unknown>)[k] !== undefined);
            if (stray.length > 0) return invalidArguments(`${stray.join(', ')} narrow a case's history across cycles; give testCaseId to use them.`);
            const base = `/projects/${args.projectId}/test-cycles/${args.cycleId}/executions/${args.executionId}`;
            if (args.view === 'changes') {
                return renderPage(await getPaged(client, `${base}/changes`, args.page, args.pageSize), toChangeEntry, args.page, args.pageSize);
            }
            return renderPage(await getPaged(client, `${base}/attempts`, args.page, args.pageSize), toAttempt, args.page, args.pageSize);
        }

        if (args.view !== undefined) return invalidArguments('view applies to cycleId with executionId; a case across cycles has no view.');
        if ((args.planId !== undefined || args.buildId !== undefined) && !client.supports('buildFilters')) {
            return unsupported(`This QC-Link cannot narrow history by plan or build (${describeFeature('buildFilters')}). Leave planId and buildId out and read the cycle of each row.`);
        }
        const query: Record<string, string | number | undefined> = {
            status: args.result,
            configurationId: args.configurationId,
            testCycleId: args.cycleId,
            executedById: args.testerId,
            current: args.currentOnly === true ? 'true' : undefined,
            planId: args.planId,
            buildId: args.buildId,
        };
        return renderPage(
            await getPaged(client, `/projects/${args.projectId}/test-cases/${args.testCaseId}/executions`, args.page, args.pageSize, query),
            toAttempt,
            args.page,
            args.pageSize
        );
    },
});
