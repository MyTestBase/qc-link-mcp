import { z } from 'zod';
import { toRequirementDetail, toRequirementSummary } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { renderOne, renderPage, renderLocalPage, getPaged, unsupported } from './helpers.js';
import { defineTool } from './types.js';

/** QC-Link refuses a longer term with 400 (backend #496); bounding it here keeps that a schema error. */
export const SEARCH_MAX_LENGTH = 100;

/** Requirement statuses QC-Link accepts as a filter (contract 2.47). */
export const REQUIREMENT_STATUSES = ['backlog', 'todo', 'in_progress', 'in_review', 'done'] as const;

export const listRequirements = defineTool({
    name: 'list_requirements',
    description:
        'List a project\'s requirements — what the product is specified to do — optionally only those whose title or description contains a search term. Use when asked what is specified, or to find a requirement id. status, priority, type, severity, assignedToId, underFolderId, githubIssue and sortBy/sortOrder filter and sort at QC-Link before paging, so the total counts only matches (contract 2.47+; refused by name on an older QC-Link). For whether requirements are covered by tests, prefer list_uncovered_requirements.',
    schema: z.object({
        projectId: z.string().min(1),
        search: z
            .string()
            .trim()
            .min(1)
            .max(SEARCH_MAX_LENGTH)
            .optional()
            .describe('Only requirements whose title or description contains this text, case-insensitive.'),
        status: z.array(z.enum(REQUIREMENT_STATUSES)).min(1).optional().describe('Only requirements in these statuses (QC-Link API contract 2.47+).'),
        priority: z.enum(['P0', 'P1', 'P2', 'P3', 'P4']).optional().describe('Only this priority (contract 2.47+).'),
        type: z.enum(['task', 'story', 'epic']).optional().describe('Only this type (contract 2.47+).'),
        severity: z.enum(['low', 'medium', 'high', 'critical']).optional().describe('Only this severity (contract 2.47+).'),
        assignedToId: z.string().min(1).optional().describe('Only requirements assigned to this user id (contract 2.47+).'),
        underFolderId: z.string().min(1).optional().describe('Only requirements in this folder and every folder below it (contract 2.47+).'),
        githubIssue: z.string().trim().min(1).max(20).optional().describe('A fragment of the linked GitHub issue number (contract 2.47+).'),
        sortBy: z.enum(['createdAt', 'updatedAt', 'title', 'priority', 'severity', 'type']).optional().describe('Sort field (contract 2.47+). Without it: newest first.'),
        sortOrder: z.enum(['asc', 'desc']).optional(),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        // Feature 144 FR-5: these filters exist from contract 2.47; an older QC-Link ignores them.
        const serverFilters = ['status', 'priority', 'type', 'severity', 'assignedToId', 'underFolderId', 'githubIssue', 'sortBy', 'sortOrder'].filter(
            (name) => (args as Record<string, unknown>)[name] !== undefined
        );
        if (serverFilters.length > 0 && !client.supports('listServerFilters')) {
            return unsupported(`This QC-Link cannot filter or sort requirements on the server (${serverFilters.join(', ')}; ${describeFeature('listServerFilters')}). Call list_requirements with only search, page and pageSize.`);
        }
        // QC-Link applies `search` before paging (backend #496, contract 1.1), so the total counts
        // matches. An older QC-Link accepts the parameter and ignores it, returning the unfiltered
        // first page — which the model would report as the matches. On one of those, say so instead.
        if (args.search !== undefined && !client.supports('requirementSearch')) {
            return unsupported(
                `This QC-Link cannot search requirements by text (${describeFeature('requirementSearch')}). Call list_requirements without a search term and read the titles, or use search_project for test cases and issues.`
            );
        }
        return renderPage(
            await getPaged(client, `/projects/${args.projectId}/requirements`, args.page, args.pageSize, {
                search: args.search,
                status: args.status === undefined ? undefined : [...new Set(args.status)].join(','),
                priority: args.priority,
                type: args.type,
                severity: args.severity,
                assignedToId: args.assignedToId,
                underFolderId: args.underFolderId,
                githubIssue: args.githubIssue,
                sortBy: args.sortBy,
                sortOrder: args.sortOrder,
            }),
            toRequirementSummary,
            args.page,
            args.pageSize
        );
    },
});

export const getRequirement = defineTool({
    name: 'get_requirement',
    description:
        'Read one requirement in full, including the test cases linked to it. Use when you need its wording or want to know what covers it.',
    schema: z.object({ projectId: z.string().min(1), requirementId: z.string().min(1) }),
    run: async (client, args) =>
        renderOne(await client.get(`/projects/${args.projectId}/requirements/${args.requirementId}`), toRequirementDetail),
});

export const listUncoveredRequirements = defineTool({
    name: 'list_uncovered_requirements',
    description:
        'List requirements in a project that no test case covers. Use when asked where test coverage is missing, or what still needs tests written.',
    schema: z.object({
        projectId: z.string().min(1),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    // QC-Link returns every uncovered requirement at once, so the page is cut here.
    run: async (client, args) =>
        renderLocalPage(
            await client.get(`/projects/${args.projectId}/requirements/orphans`),
            toRequirementSummary,
            args.page,
            args.pageSize
        ),
});
