import { describe, it, expect } from 'vitest';
import { listRequirements, getRequirement, listUncoveredRequirements } from './requirements.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-4 — requirement tools, against the shapes `qc-link-backend`'s `requirement.controller.ts`
 * actually sends:
 *
 * - list:    `{ success, data: Requirement[], meta: { total, page, limit, totalPages } }` — reads
 *            `folderId`, `page`, `limit`, and since API contract 1.1 `search` (backend #496)
 * - one:     `{ success, data: Requirement }` with `testCases` and `assignedTo` joined
 * - orphans: `{ success, total, data: Requirement[] }` — **not paged**: page/limit are ignored
 */
const requirement = (n: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `req-${n}`,
    title: `Requirement ${n}`,
    status: 'backlog',
    priority: 'P2',
    type: 'task',
    description: `The text of requirement ${n}`,
    projectId: 'p1',
    ...extra,
});

describe('FR-4: requirement tools', () => {
    it('[FR-4] AC-4.1 / FC-MCP-17: listing returns identifier, title, status and priority for each', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/requirements': ok({
                success: true,
                data: [requirement(1), requirement(2)],
                meta: { total: 2, page: 1, limit: 25, totalPages: 1 },
            }),
        });

        const page = parse<{ items: Array<Record<string, unknown>>; total: number }>(
            await listRequirements.run(client, { projectId: 'p1' })
        );

        expect(calls[0]).toEqual({ path: '/projects/p1/requirements', query: { page: 1, limit: 25 } });
        expect(page.items[0]).toMatchObject({ id: 'req-1', title: 'Requirement 1', status: 'backlog', priority: 'P2' });
        // Summary-shaped (AC-10.3): the full text is what get_requirement is for.
        expect(page.items[0]).not.toHaveProperty('description');
        expect(page.total).toBe(2);
    });

    it('[FR-4] FR-10 / FC-MCP-48: a list longer than one page reports QC-Link\'s total, not the page length', async () => {
        // QC-Link puts the total in `meta`, beside `data`. Reading the total from the page alone
        // reports "Showing all 25" for a project with 60 requirements — and offers no next page.
        const { client } = fakeClient({
            '/projects/p1/requirements': ok({
                success: true,
                data: Array.from({ length: 25 }, (_, i) => requirement(i + 1)),
                meta: { total: 60, page: 1, limit: 25, totalPages: 3 },
            }),
        });

        const page = parse<{ total: number; hasMore: boolean; more: string }>(
            await listRequirements.run(client, { projectId: 'p1' })
        );

        expect(page.total).toBe(60);
        expect(page.hasMore).toBe(true);
        expect(page.more).toContain('page 2');
    });

    it('[FR-4] FR-8 AC-8.1 / FC-MCP-17: a search term is applied by QC-Link, and the total counts matches', async () => {
        // Backend #496 (API contract 1.1): `search` is an ILIKE over title or description, applied
        // before paging, so `meta.total` is the number of matches — not the project's size.
        const { client, calls } = fakeClient({
            '/projects/p1/requirements': ok({
                success: true,
                data: [requirement(4, { title: 'Login with SSO' })],
                meta: { total: 1, page: 1, limit: 25, totalPages: 1 },
            }),
        });

        const page = parse<{ items: Array<Record<string, unknown>>; total: number; hasMore: boolean }>(
            await listRequirements.run(client, { projectId: 'p1', search: 'login' })
        );

        expect(calls[0]).toEqual({ path: '/projects/p1/requirements', query: { page: 1, limit: 25, search: 'login' } });
        expect(page.items.map((item) => item.title)).toEqual(['Login with SSO']);
        expect(page.total).toBe(1);
        expect(page.hasMore).toBe(false);
    });

    it('[FR-4] FC-MCP-17: without a search term, no search parameter is sent', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/requirements': ok({ success: true, data: [], meta: { total: 0 } }),
        });

        await listRequirements.run(client, { projectId: 'p1' });

        expect(calls[0]?.query.search).toBeUndefined();
    });

    it('[FR-4] FC-MCP-17: on a QC-Link older than contract 1.1, a search term is said to be unsupported, not silently dropped', async () => {
        // An older QC-Link accepts `search` and ignores it, returning the unfiltered first page —
        // which the model would then present as "the matches". So nothing is asked for at all.
        const { client, calls } = fakeClient({}, '1.0');

        const text = refusalOf(await listRequirements.run(client, { projectId: 'p1', search: 'login' })).text;

        expect(calls).toHaveLength(0);
        expect(text).toMatch(/cannot search requirements by text/i);
        expect(text).toContain('1.1');
        expect(text).toContain('not an empty result');
    });

    it('[FR-4] FC-MCP-17: the search term is bounded at the schema to what QC-Link accepts', () => {
        // QC-Link refuses a term over 100 characters with 400; the model should hear that from the
        // schema rather than as a refusal that reads like an access problem.
        expect(listRequirements.schema.safeParse({ projectId: 'p1', search: 'x'.repeat(100) }).success).toBe(true);
        expect(listRequirements.schema.safeParse({ projectId: 'p1', search: 'x'.repeat(101) }).success).toBe(false);
        expect(listRequirements.schema.safeParse({ projectId: 'p1', search: '   ' }).success).toBe(false);
    });

    it('[FR-4] AC-4.2 / FC-MCP-18: reading one returns its full text and the test cases linked to it', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/requirements/req-1': ok({
                success: true,
                data: requirement(1, {
                    assignedTo: { firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com' },
                    testCases: [
                        { id: 'tc-1', key: 'ECOM-1', title: 'Login works', priority: 'high', status: 'active' },
                        { id: 'tc-2', key: 'ECOM-2', title: 'Logout works', priority: 'low', status: 'active' },
                    ],
                }),
            }),
        });

        const detail = parse<Record<string, unknown>>(
            await getRequirement.run(client, { projectId: 'p1', requirementId: 'req-1' })
        );

        expect(calls[0]?.path).toBe('/projects/p1/requirements/req-1');
        expect(detail.description).toBe('The text of requirement 1');
        expect(detail.coveredBy).toEqual([
            expect.objectContaining({ id: 'tc-1', key: 'ECOM-1', title: 'Login works' }),
            expect.objectContaining({ id: 'tc-2', key: 'ECOM-2', title: 'Logout works' }),
        ]);
        expect(detail.coverage).toBe('2 linked test case(s)');
        // QC-Link names the requirement's owner `assignedTo`.
        expect(detail.owner).toBe('Asha Rao');
    });

    it('[FR-4] AC-4.3 / FC-MCP-19: uncovered requirements come from QC-Link\'s orphan list, exactly those', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/requirements/orphans': ok({ success: true, total: 2, data: [requirement(3), requirement(7)] }),
        });

        const page = parse<{ items: Array<{ id: string }>; total: number }>(
            await listUncoveredRequirements.run(client, { projectId: 'p1' })
        );

        expect(calls[0]?.path).toBe('/projects/p1/requirements/orphans');
        expect(page.items.map((item) => item.id)).toEqual(['req-3', 'req-7']);
        expect(page.total).toBe(2);
    });

    it('[FR-4] AC-4.3 / FR-10: the orphan list is paged here, because QC-Link returns all of it at once', async () => {
        // QC-Link ignores page/limit on this endpoint. Without paging here, "ask for page 2" would
        // hand back the same sixty rows again.
        const all = Array.from({ length: 60 }, (_, i) => requirement(i + 1));
        const { client } = fakeClient({
            '/projects/p1/requirements/orphans': ok({ success: true, total: 60, data: all }),
        });

        const first = parse<{ items: Array<{ id: string }>; total: number; hasMore: boolean }>(
            await listUncoveredRequirements.run(client, { projectId: 'p1', pageSize: 25 })
        );
        const third = parse<{ items: Array<{ id: string }>; hasMore: boolean }>(
            await listUncoveredRequirements.run(client, { projectId: 'p1', page: 3, pageSize: 25 })
        );

        expect(first.items).toHaveLength(25);
        expect(first.items[0]?.id).toBe('req-1');
        expect(first.total).toBe(60);
        expect(first.hasMore).toBe(true);
        expect(third.items.map((item) => item.id)).toEqual(all.slice(50).map((r) => r.id));
        expect(third.hasMore).toBe(false);
    });

    it('[FR-4] AC-4.4 / FC-MCP-20: a requirement from another project is a refusal, never an empty requirement', async () => {
        // QC-Link scopes the lookup by project id and answers 404 — this must reach the model as a
        // refusal, not as `{}`.
        const { client } = fakeClient({
            '/projects/p1/requirements/req-other': refused(404, 'Requirement not found'),
        });

        const text = refusalOf(await getRequirement.run(client, { projectId: 'p1', requirementId: 'req-other' })).text;

        expect(text).toContain('QC-Link did not return data');
        expect(text).toContain('not_found');
        expect(text).toContain('not an empty result');
    });

    it('[FR-4] a refused requirement list is a refusal, not "no requirements"', async () => {
        const { client } = fakeClient({ '/projects/p1/requirements': refused(403) });

        const text = refusalOf(await listRequirements.run(client, { projectId: 'p1' })).text;

        expect(text).toContain('refused');
        expect(text).not.toMatch(/"items"/);
    });
});
