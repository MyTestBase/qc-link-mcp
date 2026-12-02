import { z } from 'zod';
import { toIssueSummary, toRequirementSummary, toTestCaseSummary, unwrapCollection } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { getPaged } from './helpers.js';
import { SEARCH_MAX_LENGTH } from './requirements.js';
import { refusal, defineTool } from './types.js';
import { boundResponse, normalisePageRequest } from '../mappers/paging.js';

/**
 * FR-8 — free-text search across a project.
 *
 * QC-Link has no single cross-entity search endpoint, so this fans out across the list endpoints that
 * accept a search term and labels each result with what it is (AC-8.1). The labelling is not
 * cosmetic: without it a model cannot tell a requirement from a test case with a similar title, and
 * will answer about the wrong one.
 *
 * **Requirements are searched only where QC-Link can search them** — API contract 1.1 and newer
 * (backend #496). An older QC-Link ignores `search` on the requirement list and returns the first
 * page of every requirement, which this tool would then present as matches. Against one of those the
 * response says requirements were not searched, instead of carrying a list that would read as
 * matches or an empty one that would read as "none matched".
 */
const requirementsNotSearched = (): string =>
    `Not searched: this QC-Link cannot search requirements by text (${describeFeature('requirementSearch')}). Use list_requirements and read the titles.`;

export const searchProject = defineTool({
    name: 'search_project',
    description:
        'Search a project by free text across test cases, requirements and defects at once, when you do not have an id. Each result says which kind of thing it is. Prefer a specific list tool when you already know what you are looking for.',
    schema: z.object({
        projectId: z.string().min(1),
        query: z.string().trim().min(1).max(SEARCH_MAX_LENGTH).describe('The text to search for.'),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        const { pageSize } = normalisePageRequest(1, args.pageSize);
        const searchRequirements = client.supports('requirementSearch');

        const [cases, issues, requirements] = await Promise.all([
            getPaged(client, `/projects/${args.projectId}/test-cases`, 1, pageSize, { search: args.query }),
            getPaged(client, '/issues', 1, pageSize, { projectId: args.projectId, search: args.query }),
            searchRequirements
                ? getPaged(client, `/projects/${args.projectId}/requirements`, 1, pageSize, { search: args.query })
                : Promise.resolve(undefined),
        ]);

        // If any leg was refused, the whole search is reported as refused. Returning the others
        // would present a partial answer as a complete one — the caller would conclude nothing
        // matched in the missing category (hard rule 5).
        if (!cases.ok) return refusal(cases.failure);
        if (!issues.ok) return refusal(issues.failure);
        if (requirements && !requirements.ok) return refusal(requirements.failure);

        const caseHits = unwrapCollection(cases.data);
        const issueHits = unwrapCollection(issues.data);
        const requirementHits = requirements ? unwrapCollection(requirements.data) : undefined;
        const totalFound = caseHits.total + issueHits.total + (requirementHits?.total ?? 0);
        const searched = requirementHits ? 'test cases, requirements and defects' : 'test cases and defects';

        return boundResponse(
            JSON.stringify(
                {
                    query: args.query,
                    totalFound,
                    note:
                        totalFound === 0
                            ? `Nothing matched among ${searched}. This is an empty result, not a refusal — the search succeeded.`
                            : `Showing up to ${pageSize} of each kind. Use list_test_cases, list_requirements or list_issues with the same search to page through one kind.`,
                    testCases: caseHits.items.map((raw) => ({ kind: 'test_case', ...toTestCaseSummary(raw) })),
                    requirements: requirementHits
                        ? requirementHits.items.map((raw) => ({ kind: 'requirement', ...toRequirementSummary(raw) }))
                        : requirementsNotSearched(),
                    issues: issueHits.items.map((raw) => ({ kind: 'issue', ...toIssueSummary(raw) })),
                },
                null,
                2
            )
        );
    },
});
