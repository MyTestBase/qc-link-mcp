import { z } from 'zod';
import { toProjectSummary } from '../mappers/entities.js';
import { renderOne, renderPage, getPaged } from './helpers.js';
import { defineTool } from './types.js';

const pageArgs = {
    page: z.number().int().min(1).optional().describe('Which page of results, starting at 1.'),
    pageSize: z.number().int().min(1).max(100).optional().describe('How many results per page (default 25, max 100).'),
};

export const listProjects = defineTool({
    name: 'list_projects',
    description:
        'List the QC-Link projects you can see. Start here when you do not yet know which project holds the tests, requirements or defects you need — every other tool needs a project id.',
    schema: z.object(pageArgs),
    run: async (client, args) =>
        renderPage(await getPaged(client, '/projects', args.page, args.pageSize), toProjectSummary, args.page, args.pageSize),
});

export const getProject = defineTool({
    name: 'get_project',
    description:
        'Read one QC-Link project by id. Use when you already have a project id and want its name, key and status; use list_projects to find the id first.',
    schema: z.object({ projectId: z.string().min(1).describe('The project id.') }),
    run: async (client, args) => renderOne(await client.get(`/projects/${args.projectId}`), toProjectSummary),
});
