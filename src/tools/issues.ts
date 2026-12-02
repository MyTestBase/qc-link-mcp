import { z } from 'zod';
import { toIssueDetail, toIssueSummary } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { renderOne, renderPage, getPaged, unsupported } from './helpers.js';
import { defineTool } from './types.js';

/** QC-Link's issue status categories (`ProjectStatus.category`). Open = `new` + `in_progress`. */
export const STATUS_CATEGORIES = ['new', 'in_progress', 'closed'] as const;
type StatusCategory = (typeof STATUS_CATEGORIES)[number];

const OPEN_CATEGORIES: readonly StatusCategory[] = ['new', 'in_progress'];

export const listIssues = defineTool({
    name: 'list_issues',
    description:
        'List defects raised in a project, optionally only open ones (openOnly) or those in given status categories, and optionally those matching a search. Each says whether it is open or closed (statusCategory). Use when asked what is broken, what is outstanding, or to find an issue id.',
    schema: z.object({
        projectId: z.string().min(1),
        openOnly: z
            .boolean()
            .optional()
            .describe('Only issues that are not closed — status category "new" or "in_progress".'),
        statusCategory: z
            .array(z.enum(STATUS_CATEGORIES))
            .min(1)
            .optional()
            .describe('Only issues in these status categories. Use openOnly for "open"; use ["closed"] for closed ones.'),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        // Two ways to ask for the same thing must not disagree. Rather than pick one silently, refuse
        // the combination and say which to use.
        if (args.openOnly && args.statusCategory !== undefined) {
            return unsupported(
                'Give either openOnly or statusCategory, not both. openOnly is the same as statusCategory ["new", "in_progress"].'
            );
        }

        const categories: readonly StatusCategory[] | undefined = args.openOnly ? OPEN_CATEGORIES : args.statusCategory;

        // AC-7.3: the narrowing happens at QC-Link, before paging, so the total counts only matching
        // issues (backend #495, contract 1.2). An older QC-Link accepts `statusCategory` and ignores
        // it — every issue, closed ones included, would come back as "the open ones". Filtering the
        // returned page here instead would make the answer a page of whatever happened to come back.
        // Both are confident wrong answers, so on an older QC-Link this says so instead.
        if (categories !== undefined && !client.supports('issueStatusCategory')) {
            return unsupported(
                `This QC-Link cannot narrow issues by status (${describeFeature('issueStatusCategory')}). Call list_issues without openOnly or statusCategory: every issue carries a statusCategory — "new", "in_progress" or "closed" — and the open ones are those that are not "closed".`
            );
        }

        return renderPage(
            await getPaged(client, '/issues', args.page, args.pageSize, {
                projectId: args.projectId,
                search: args.search,
                statusCategory: categories === undefined ? undefined : [...new Set(categories)].join(','),
            }),
            toIssueSummary,
            args.page,
            args.pageSize
        );
    },
});

export const getIssue = defineTool({
    name: 'get_issue',
    description:
        'Read one defect in full, including its description and the test cases linked to it. Use when you need the detail behind an issue, or what it affects.',
    schema: z.object({ issueId: z.string().min(1) }),
    run: async (client, args) => renderOne(await client.get(`/issues/${args.issueId}`), toIssueDetail),
});
