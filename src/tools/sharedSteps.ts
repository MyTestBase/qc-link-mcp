import { z } from 'zod';
import { boundResponse } from '../mappers/paging.js';
import { GROUP_LIST_BOUND, GROUP_NAME_MAX, USAGE_PAGE_SIZE, isUuid, loadGroups, notFoundText, readGroup, readUsage, type GroupSummary } from './sharedStepSupport.js';
import { defineTool, invalidArguments, refusal } from './types.js';

/**
 * `get_shared_steps` — feature 135, FR-1. The one read tool for the shared step library: list the groups,
 * read one by id or exact name with its steps, or read the cases that use it a page at a time.
 *
 * Every answer is bounded (NFR-2) and says when it is cut; a refusal is shown as received (hard rule 5).
 * The description is contract text (`contracts/shared-step-tools.md`).
 */

const DESCRIPTION_IN_LIST = 200;

const listRow = (group: GroupSummary): Record<string, unknown> => ({
    id: group.id,
    name: group.name,
    ...(group.description !== null && group.description !== ''
        ? { description: group.description.length > DESCRIPTION_IN_LIST ? `${group.description.slice(0, DESCRIPTION_IN_LIST)}…` : group.description }
        : {}),
    stepCount: group.stepCount,
    usageCount: group.usageCount,
});

export const getSharedSteps = defineTool({
    name: 'get_shared_steps',
    description:
        'Find a project\'s shared step groups — the reusable blocks of steps that many test cases point at (for example "Log in as Property Owner"). With no id or name it lists every group with its step count and how many cases use it (up to 200, and it says when there are more). With id or name it returns that group\'s steps in order. Add usage: true to list the cases that use the group, a page at a time. Use this before create_test_case or update_test_case to find the exact name of a group to reference, and before update_shared_step to see what an edit would change. Read-only.',
    schema: z.object({
        projectId: z.string().min(1),
        id: z.string().trim().min(1).max(100).optional().describe('A group id. Give id or name, not both.'),
        name: z.string().trim().min(1).max(GROUP_NAME_MAX).optional().describe('The exact group name (case-sensitive).'),
        usage: z.boolean().optional().describe('List the cases that use the group (needs id or name), a page of 100 at a time.'),
        page: z.number().int().min(1).max(1000).optional().describe('With usage: true only.'),
    }),
    run: async (client, args) => {
        if (args.id !== undefined && args.name !== undefined) return invalidArguments('Give id or name, not both.');
        if (args.usage === true && args.id === undefined && args.name === undefined) {
            return invalidArguments('usage: true says which group to read the cases of: give id or name.');
        }
        if (args.page !== undefined && args.usage !== true) return invalidArguments('page applies only with usage: true.');
        if (args.id !== undefined && !isUuid(args.id)) return invalidArguments(`id must be a shared step group id (a UUID); "${args.id.slice(0, 60)}" is not. Find ids by listing the groups, or give the exact name.`);

        // The whole library.
        if (args.id === undefined && args.name === undefined) {
            const listed = await loadGroups(client, args.projectId);
            if (!listed.ok) return listed.output;
            const { library } = listed;
            return boundResponse(
                JSON.stringify({
                    projectId: args.projectId,
                    groups: library.shown.map(listRow),
                    total: library.total,
                    shown: library.shown.length,
                    truncated: library.truncated,
                    ...(library.truncated ? { note: `${library.total} groups in all; the first ${GROUP_LIST_BOUND} are shown. Ask for one by name.` } : {}),
                })
            );
        }

        // One group — by id (read directly) or by exact name (found in the list first).
        let id = args.id;
        if (id === undefined) {
            const listed = await loadGroups(client, args.projectId);
            if (!listed.ok) return listed.output;
            const wanted = args.name as string;
            const found = listed.library.all.find((g) => g.name === wanted);
            if (found === undefined) return refusal({ kind: 'not_found', message: notFoundText(wanted, listed.library.all, false) });
            id = found.id;
        }
        const read = await readGroup(client, args.projectId, id);
        if (!read.ok) return read.output;
        const group = read.group;

        if (args.usage === true) {
            const page = args.page ?? 1;
            const used = await readUsage(client, args.projectId, group.id, page, USAGE_PAGE_SIZE);
            if (!used.ok) return used.output;
            return boundResponse(
                JSON.stringify(
                    {
                        group: { id: group.id, name: group.name },
                        usageCount: used.usage.count,
                        page,
                        pageSize: USAGE_PAGE_SIZE,
                        cases: used.usage.cases.map((c) => ({ key: c.key, title: c.title, status: c.status })),
                        hasMore: page * USAGE_PAGE_SIZE < used.usage.count,
                    },
                    null,
                    2
                )
            );
        }

        return boundResponse(
            JSON.stringify(
                {
                    group: {
                        id: group.id,
                        name: group.name,
                        description: group.description,
                        stepCount: group.stepCount,
                        usageCount: group.usageCount,
                        steps: group.steps.map((s, index) => ({ position: index + 1, action: s.action, testData: s.testData, expectedResult: s.expectedResult })),
                    },
                },
                null,
                2
            )
        );
    },
});
