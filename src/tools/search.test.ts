import { describe, it, expect } from 'vitest';
import { searchProject } from './search.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-8 — free-text search across a project.
 *
 * QC-Link has no cross-entity search, so `search_project` fans out to the test-case list, the issue
 * list and — on API contract 1.1 and newer (backend #496) — the requirement list, each of which
 * applies `search` at QC-Link (`ILIKE`). An older QC-Link's requirement list does **not** read
 * `search` at all: asking it would return the first page of every requirement, which this tool would
 * then present as matches, so against one of those requirements are reported as not searched.
 */
const CASES = '/projects/p1/test-cases';
const ISSUES = '/issues';
const REQS = '/projects/p1/requirements';

interface SearchView {
    query: string;
    totalFound: number;
    note: string;
    testCases: Array<Record<string, unknown>>;
    issues: Array<Record<string, unknown>>;
    requirements: unknown;
}

const caseHit = { id: 'tc-1', key: 'ECOM-1', title: 'Login with valid password', priority: 'high', status: 'active' };
const issueHit = { id: 'is-1', issueNumber: 7, title: 'Login button unresponsive', status: { name: 'New', category: 'new' } };
const reqHit = { id: 'req-1', title: 'Login with SSO', status: 'approved', priority: 'P1', description: 'SSO login' };

const noRequirements = ok({ success: true, data: [], meta: { total: 0 } });

describe('FR-8: search across a project', () => {
    it('[FR-8] AC-8.1 / FC-MCP-31: matches from each kind come back labelled with what they are', async () => {
        const { client } = fakeClient({
            [CASES]: ok({ data: [caseHit], total: 1, page: 1, limit: 25 }),
            [ISSUES]: ok({ success: true, data: [issueHit], meta: { total: 1 } }),
            [REQS]: ok({ success: true, data: [reqHit], meta: { total: 1, page: 1, limit: 25, totalPages: 1 } }),
        });

        const view = parse<SearchView>(await searchProject.run(client, { projectId: 'p1', query: 'login' }));

        expect(view.testCases).toEqual([{ kind: 'test_case', ...caseHit }]);
        expect(view.issues).toEqual([
            { kind: 'issue', id: 'is-1', number: 7, title: 'Login button unresponsive', status: 'New', statusCategory: 'new' },
        ]);
        expect(view.requirements).toEqual([
            { kind: 'requirement', id: 'req-1', title: 'Login with SSO', status: 'approved', priority: 'P1' },
        ]);
        expect(view.totalFound).toBe(3);
    });

    it('[FR-8] AC-8.1 / FC-MCP-31: the term is applied by QC-Link, scoped to the project, on each leg', async () => {
        const { client, calls } = fakeClient({
            [CASES]: ok({ data: [], total: 0 }),
            [ISSUES]: ok({ success: true, data: [], meta: { total: 0 } }),
            [REQS]: noRequirements,
        });

        await searchProject.run(client, { projectId: 'p1', query: 'login' });

        expect(calls).toHaveLength(3);
        expect(calls).toEqual(
            expect.arrayContaining([
                { path: CASES, query: { page: 1, limit: 25, search: 'login' } },
                { path: ISSUES, query: { page: 1, limit: 25, projectId: 'p1', search: 'login' } },
                { path: REQS, query: { page: 1, limit: 25, search: 'login' } },
            ])
        );
    });

    it('[FR-8] AC-8.1: on a QC-Link older than contract 1.1, requirements are not searched, and the result says so', async () => {
        const { client, calls } = fakeClient(
            {
                [CASES]: ok({ data: [caseHit], total: 1 }),
                [ISSUES]: ok({ success: true, data: [], meta: { total: 0 } }),
            },
            '1.0'
        );

        const view = parse<SearchView>(await searchProject.run(client, { projectId: 'p1', query: 'login' }));

        // No request whose result would be every requirement, and no empty list that reads as
        // "no requirement mentions login".
        expect(calls.map((call) => call.path)).not.toContain(REQS);
        expect(Array.isArray(view.requirements)).toBe(false);
        expect(String(view.requirements)).toMatch(/not searched/i);
        expect(String(view.requirements)).toContain('1.1');
        expect(String(view.requirements)).toContain('list_requirements');
        expect(view.totalFound).toBe(1);
    });

    it('[FR-8] AC-8.2 / FC-MCP-32, 46: a search matching nothing is an explicit empty result, not a refusal', async () => {
        const { client } = fakeClient({
            [CASES]: ok({ data: [], total: 0 }),
            [ISSUES]: ok({ success: true, data: [], meta: { total: 0 } }),
            [REQS]: noRequirements,
        });

        const text = await searchProject.run(client, { projectId: 'p1', query: 'zzz-no-such-thing' });
        const view = parse<SearchView>(text);

        expect(view.totalFound).toBe(0);
        expect(view.requirements).toEqual([]);
        expect(view.note).toContain('not a refusal');
        expect(view.note).toContain('requirements');
        expect(text).not.toContain('QC-Link did not return data');
    });

    it('[FR-8] AC-8.2 / FC-MCP-32: one refused leg refuses the whole search, rather than reporting a partial answer as complete', async () => {
        const { client } = fakeClient({
            [CASES]: ok({ data: [caseHit], total: 1 }),
            [ISSUES]: refused(403),
            [REQS]: noRequirements,
        });

        const text = refusalOf(await searchProject.run(client, { projectId: 'p1', query: 'login' })).text;

        expect(text).toContain('QC-Link did not return data');
        expect(text).toContain('refused');
        expect(text).not.toContain('ECOM-1');
    });

    it('[FR-8] AC-8.2 / FC-MCP-32: a refused requirement leg refuses the whole search too', async () => {
        const { client } = fakeClient({
            [CASES]: ok({ data: [caseHit], total: 1 }),
            [ISSUES]: ok({ success: true, data: [], meta: { total: 0 } }),
            [REQS]: refused(403),
        });

        const text = refusalOf(await searchProject.run(client, { projectId: 'p1', query: 'login' })).text;

        expect(text).toContain('QC-Link did not return data');
        expect(text).not.toContain('ECOM-1');
    });

    it('[FR-8] AC-8.3 / FC-MCP-33: results obey the collection bound — pageSize is clamped and pushed to QC-Link', async () => {
        const { client, calls } = fakeClient({
            [CASES]: ok({ data: [], total: 0 }),
            [ISSUES]: ok({ success: true, data: [], meta: { total: 0 } }),
            [REQS]: noRequirements,
        });

        await searchProject.run(client, { projectId: 'p1', query: 'login', pageSize: 500 });

        expect(calls).toHaveLength(3);
        for (const call of calls) expect(call.query.limit).toBe(100);
    });

    it('[FR-8] AC-8.3 / FC-MCP-33: totalFound counts every match QC-Link reports, not just the ones shown', async () => {
        const { client } = fakeClient({
            [CASES]: ok({ data: Array.from({ length: 25 }, (_, i) => ({ ...caseHit, id: `tc-${i}` })), total: 40 }),
            [ISSUES]: ok({ success: true, data: [issueHit], meta: { total: 3 } }),
            [REQS]: ok({ success: true, data: [reqHit], meta: { total: 5, page: 1, limit: 25, totalPages: 1 } }),
        });

        const view = parse<SearchView>(await searchProject.run(client, { projectId: 'p1', query: 'login' }));

        expect(view.testCases).toHaveLength(25);
        expect(view.totalFound).toBe(48);
        expect(view.note).toMatch(/list_test_cases/);
        expect(view.note).toMatch(/list_requirements/);
    });

    it('[FR-8] the query is bounded at the schema to what QC-Link\'s requirement search accepts', () => {
        expect(searchProject.schema.safeParse({ projectId: 'p1', query: 'x'.repeat(100) }).success).toBe(true);
        expect(searchProject.schema.safeParse({ projectId: 'p1', query: 'x'.repeat(101) }).success).toBe(false);
        expect(searchProject.schema.safeParse({ projectId: 'p1', query: '  ' }).success).toBe(false);
    });
});
