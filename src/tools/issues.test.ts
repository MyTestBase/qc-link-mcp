import { describe, it, expect } from 'vitest';
import { listIssues, getIssue } from './issues.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-7 — issues, against the shapes `qc-link-backend`'s `issue.controller.ts` sends:
 *
 * - list: `{ success, data: Issue[], meta: { total, page, limit, totalPages } }`
 * - one:  `{ success, data: Issue }` with `testCases` joined
 *
 * An issue's `status` is **a joined `ProjectStatus` row** (`{ id, name, category }`, category one of
 * `new | in_progress | closed`), not a string. Since API contract 1.2 (backend #495) the list endpoint
 * also narrows by `statusCategory` (comma-separated); an older QC-Link ignores that parameter and
 * returns every issue, which is why the tool checks the contract before sending it.
 */
const status = (name: string, category: string): Record<string, unknown> => ({ id: `st-${category}`, name, category, order: 1 });

const issue = (n: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `is-${n}`,
    issueNumber: n,
    title: `Defect ${n}`,
    description: `What goes wrong in defect ${n}`,
    status: status('In Progress', 'in_progress'),
    statusId: 'st-in_progress',
    priority: 'high',
    severity: 'Critical',
    assignee: { firstName: 'Kiran', lastName: 'Shah', email: 'kiran@example.com' },
    ...extra,
});

describe('FR-7: issues', () => {
    it('[FR-7] AC-7.1 / FC-MCP-28: listing returns identifier, title, status, severity and assignee', async () => {
        const { client, calls } = fakeClient({
            '/issues': ok({ success: true, data: [issue(1)], meta: { total: 1, page: 1, limit: 25, totalPages: 1 } }),
        });

        const page = parse<{ items: Array<Record<string, unknown>> }>(await listIssues.run(client, { projectId: 'p1' }));

        expect(calls[0]).toEqual({ path: '/issues', query: { page: 1, limit: 25, projectId: 'p1' } });
        expect(page.items[0]).toEqual({
            id: 'is-1',
            number: 1,
            title: 'Defect 1',
            // The status's name, not "[object Object]" and not missing.
            status: 'In Progress',
            statusCategory: 'in_progress',
            severity: 'Critical',
            assignee: 'Kiran Shah',
        });
    });

    it('[FR-7] AC-7.1: an issue with no status row still lists, with no invented status', async () => {
        const { client } = fakeClient({
            '/issues': ok({ success: true, data: [issue(2, { status: null, statusId: null })], meta: { total: 1 } }),
        });

        const page = parse<{ items: Array<Record<string, unknown>> }>(await listIssues.run(client, { projectId: 'p1' }));

        expect(page.items[0]).not.toHaveProperty('status');
        expect(page.items[0]).toMatchObject({ id: 'is-2', title: 'Defect 2' });
    });

    it('[FR-7] FR-10 / FC-MCP-48: an issue list longer than a page reports QC-Link\'s total from `meta`', async () => {
        const { client } = fakeClient({
            '/issues': ok({
                success: true,
                data: Array.from({ length: 25 }, (_, i) => issue(i + 1)),
                meta: { total: 90, page: 1, limit: 25, totalPages: 4 },
            }),
        });

        const page = parse<{ total: number; hasMore: boolean }>(await listIssues.run(client, { projectId: 'p1' }));

        expect(page.total).toBe(90);
        expect(page.hasMore).toBe(true);
    });

    it('[FR-7] AC-7.3 / FC-MCP-30: "open only" is narrowed at QC-Link by status category, and the total counts open issues', async () => {
        // Backend #495 (API contract 1.2): `statusCategory=new,in_progress` is applied before paging,
        // so the page and its total are the open issues — not a page of everything filtered here.
        const { client, calls } = fakeClient({
            '/issues': ok({ success: true, data: [issue(1)], meta: { total: 31, page: 1, limit: 25, totalPages: 2 } }),
        });

        const page = parse<{ items: Array<Record<string, unknown>>; total: number }>(
            await listIssues.run(client, { projectId: 'p1', openOnly: true })
        );

        expect(calls).toHaveLength(1);
        expect(calls[0]).toEqual({
            path: '/issues',
            query: { page: 1, limit: 25, projectId: 'p1', statusCategory: 'new,in_progress' },
        });
        expect(page.total).toBe(31);
    });

    it('[FR-7] AC-7.3: explicit status categories are sent as one comma-separated parameter, without duplicates', async () => {
        const { client, calls } = fakeClient({ '/issues': ok({ success: true, data: [], meta: { total: 0 } }) });

        await listIssues.run(client, { projectId: 'p1', statusCategory: ['closed'] });
        await listIssues.run(client, { projectId: 'p1', statusCategory: ['new', 'closed', 'new'] });

        expect(calls[0]?.query.statusCategory).toBe('closed');
        expect(calls[1]?.query.statusCategory).toBe('new,closed');
    });

    it('[FR-7] AC-7.3: openOnly and statusCategory together are refused rather than one silently winning', async () => {
        const { client, calls } = fakeClient({});

        const text = refusalOf(await listIssues.run(client, { projectId: 'p1', openOnly: true, statusCategory: ['closed'] })).text;

        expect(calls).toHaveLength(0);
        expect(text).toMatch(/either openOnly or statusCategory/i);
    });

    it('[FR-7] AC-7.3: the schema accepts only QC-Link\'s three status categories', () => {
        expect(listIssues.schema.safeParse({ projectId: 'p1', statusCategory: ['new', 'in_progress'] }).success).toBe(true);
        expect(listIssues.schema.safeParse({ projectId: 'p1', statusCategory: ['open'] }).success).toBe(false);
        expect(listIssues.schema.safeParse({ projectId: 'p1', statusCategory: [] }).success).toBe(false);
    });

    it('[FR-7] AC-7.3 / FC-MCP-30: on a QC-Link older than contract 1.2, "open only" is said to be unsupported — never answered with every issue', async () => {
        // An older QC-Link accepts `statusCategory` and ignores it: closed issues would come back as
        // "the open ones". Filtering the returned page here would make the answer a page of whatever
        // came back. Both are wrong answers delivered with confidence, so the tool says plainly that
        // it cannot, and asks QC-Link for nothing.
        for (const version of ['1.0', '1.1']) {
            const { client, calls } = fakeClient({}, version);

            const text = refusalOf(await listIssues.run(client, { projectId: 'p1', openOnly: true })).text;

            expect(calls).toHaveLength(0);
            expect(text).toMatch(/cannot narrow issues by status/i);
            expect(text).toContain('1.2');
            expect(text).toContain('statusCategory');
            expect(text).toContain('not an empty result');
        }
    });

    it('[FR-7] AC-7.3: without "open only", no status filter is sent at all', async () => {
        const { client, calls } = fakeClient({ '/issues': ok({ success: true, data: [], meta: { total: 0 } }) });

        await listIssues.run(client, { projectId: 'p1', openOnly: false, search: 'checkout' });

        expect(calls[0]?.query).toEqual({ page: 1, limit: 25, projectId: 'p1', search: 'checkout' });
        expect(calls[0]?.query).not.toHaveProperty('status');
    });

    it('[FR-7] AC-7.2 / FC-MCP-29: reading one issue returns its description and linked test cases and requirements', async () => {
        const { client, calls } = fakeClient({
            '/issues/is-1': ok({
                success: true,
                data: issue(1, {
                    testCases: [{ id: 'tc-1', key: 'ECOM-1', title: 'Checkout total', priority: 'high', status: 'active' }],
                    requirements: [{ id: 'req-4', title: 'Totals include tax', status: 'approved', priority: 'P1' }],
                }),
            }),
        });

        const detail = parse<Record<string, unknown>>(await getIssue.run(client, { issueId: 'is-1' }));

        expect(calls[0]?.path).toBe('/issues/is-1');
        expect(detail.description).toBe('What goes wrong in defect 1');
        expect(detail.status).toBe('In Progress');
        expect(detail.linkedTestCases).toEqual([
            { id: 'tc-1', key: 'ECOM-1', title: 'Checkout total', priority: 'high', status: 'active' },
        ]);
        expect(detail.linkedRequirements).toEqual([
            { id: 'req-4', title: 'Totals include tax', status: 'approved', priority: 'P1' },
        ]);
    });

    it('[FR-7] AC-7.2: when QC-Link sends no requirement links, that is said — not rendered as "linked to none"', async () => {
        // QC-Link links issues to test cases only; requirements are reached through those cases. An
        // empty `linkedRequirements` would tell the model this defect touches no requirement.
        const { client } = fakeClient({
            '/issues/is-1': ok({
                success: true,
                data: issue(1, { testCases: [{ id: 'tc-1', key: 'ECOM-1', title: 'Checkout total' }] }),
            }),
        });

        const detail = parse<Record<string, unknown>>(await getIssue.run(client, { issueId: 'is-1' }));

        expect(detail).not.toHaveProperty('linkedRequirements');
        expect(String(detail.requirements)).toMatch(/get_test_case/);
        expect(detail.linkedTestCases).toEqual([{ id: 'tc-1', key: 'ECOM-1', title: 'Checkout total' }]);
    });

    it('[FR-7] an issue the account cannot see is a refusal, not an empty issue', async () => {
        const { client } = fakeClient({ '/issues/is-x': refused(404, 'Issue not found') });

        const text = refusalOf(await getIssue.run(client, { issueId: 'is-x' })).text;

        expect(text).toContain('not_found');
        expect(text).toContain('not an empty result');
    });
});
