import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, textOf, type LiveHarness } from './liveClient.js';
import { TOOL_REGISTRY, MAX_DEFAULT_TOOLS } from '../../src/tools/registry.js';
import { checkContractVersion, supportsFeature } from '../../src/client/version.js';

/**
 * Gate 4 — the tools driven against a **real running QC-Link**, through a real MCP client.
 *
 * Requires QC-Link up and these set:
 *   QC_LINK_API_URL=http://localhost:3000/api/v1  QC_LINK_TOKEN=qclp_…
 */
const API_URL = process.env.QC_LINK_API_URL ?? 'http://localhost:3000/api/v1';
const TOKEN = process.env.QC_LINK_TOKEN ?? '';

let harness: LiveHarness;
/** The API contract the QC-Link under test reports; decides which filter behaviour to expect. */
let serverContract: string | undefined;

beforeAll(async () => {
    const outcome = await checkContractVersion(API_URL);
    serverContract = outcome.serverVersion;
    harness = await startServer({ QC_LINK_API_URL: API_URL, QC_LINK_TOKEN: TOKEN });
}, 60_000);

afterAll(async () => {
    await harness?.close();
});

const call = async (name: string, args: Record<string, unknown> = {}): Promise<string> =>
    textOf(await harness.client.callTool({ name, arguments: args }));

/** The whole MCP result, for assertions on `isError` as well as the text (issue #17). */
const callResult = async (name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; text: string }> => {
    const result = await harness.client.callTool({ name, arguments: args });
    return { isError: result.isError === true, text: textOf(result) };
};

describe('FR-1, FR-9: the server advertises a bounded, task-shaped surface', () => {
    it('[FR-1] AC-1.1 / FC-MCP-1: the handshake completes and tools are advertised', async () => {
        const { tools } = await harness.client.listTools();

        expect(tools.length).toBe(TOOL_REGISTRY.length);
        expect(tools.length).toBeLessThanOrEqual(MAX_DEFAULT_TOOLS);
    });

    it('[FR-9] AC-9.3 / FC-MCP-36: what the client actually sees mentions no endpoints', async () => {
        const { tools } = await harness.client.listTools();

        // Asserted against the advertised surface, not the registry — the registry test proves the
        // source is clean; this proves nothing re-introduces it in transit.
        for (const tool of tools) {
            expect(`${tool.name} ${tool.description ?? ''}`).not.toMatch(/\b(GET|POST|endpoint|https?:\/\/)\b/i);
        }
    });
});

describe('FR-3: project discovery', () => {
    it('[FR-3] AC-3.1 / FC-MCP-15: lists the projects the token owner can see', async () => {
        const text = await call('list_projects');
        const page = JSON.parse(text) as { items: unknown[]; total: number; more: string };

        expect(Array.isArray(page.items)).toBe(true);
        expect(typeof page.total).toBe('number');
        expect(page.more.length).toBeGreaterThan(0);
    });

    it('[FR-2] AC-2.2 / FC-MCP-42: an id that is not visible surfaces a refusal, NOT an empty result', async () => {
        const { isError, text } = await callResult('get_project', { projectId: '00000000-0000-4000-8000-000000000000' });

        // The single most important assertion in this suite. An empty object or "no items found"
        // here would have the model tell a QA their project is empty — and without the protocol's
        // error flag an MCP client would treat the refusal as a successful read (issue #17).
        expect(isError).toBe(true);
        expect(text).toMatch(/did not return data|not_found|refused|unauthenticated/i);
        expect(text).toContain('do not report it as');
    });
});

describe('FR-10: collections are bounded and continuable', () => {
    it('[FR-10] AC-10.1, AC-10.2 / FC-MCP-47, 48: a default page states its total and how to continue', async () => {
        const projects = JSON.parse(await call('list_projects')) as { items: Array<{ id: string }> };
        if (projects.items.length === 0) return;

        const text = await call('list_test_cases', { projectId: projects.items[0]!.id });
        const page = JSON.parse(text) as { pageSize: number; total: number; more: string };

        expect(page.pageSize).toBeLessThanOrEqual(100);
        expect(page.more).toBeTruthy();
    });

    it('[FR-10] AC-10.4 / FC-MCP-50: a page past the end is empty, not an error', async () => {
        const projects = JSON.parse(await call('list_projects')) as { items: Array<{ id: string }> };
        if (projects.items.length === 0) return;

        const page = JSON.parse(
            await call('list_test_cases', { projectId: projects.items[0]!.id, page: 9999 })
        ) as { items: unknown[]; hasMore: boolean };

        expect(page.items).toEqual([]);
        expect(page.hasMore).toBe(false);
    });

    it('[NFR-2] FC-MCP-52: no response exceeds the context bound', async () => {
        const projects = JSON.parse(await call('list_projects')) as { items: Array<{ id: string }> };
        if (projects.items.length === 0) return;

        for (const tool of ['list_test_cases', 'list_requirements', 'list_test_cycles']) {
            const text = await call(tool, { projectId: projects.items[0]!.id, pageSize: 100 });
            expect(text.length, `${tool} response`).toBeLessThanOrEqual(25_000);
        }
    });
});

describe('FR-11: the escape hatch cannot leave QC-Link or change anything', () => {
    it('[FR-11] AC-11.1 / FC-MCP-54: reaches a capability with no dedicated tool', async () => {
        const { isError, text } = await callResult('qc_link_read', { path: '/projects' });

        expect(isError).toBe(false);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/did not return data/i);
    });

    it('[FR-11] FC-MCP-57: cannot be pointed at another host', async () => {
        // If this ever passes through, the user's QC-Link token goes to somebody else's server.
        const { isError, text } = await callResult('qc_link_read', { path: 'https://example.com/anything' });

        expect(isError).toBe(true);
        expect(text).toMatch(/did not return data|not a valid QC-Link path/i);
    });

    it('[FR-11] FC-MCP-57: cannot traverse out of the API root', async () => {
        const { isError, text } = await callResult('qc_link_read', { path: '../../../etc/passwd' });

        expect(isError).toBe(true);
        expect(text).toMatch(/did not return data|not a valid QC-Link path/i);
    });
});

describe('FR-2, NFR-1: the credential', () => {
    it('[NFR-1] FC-MCP-62: no tool response contains the token', async () => {
        const text = await call('list_projects');

        expect(text).not.toContain(TOKEN);
    });
});

/**
 * FR-4 … FR-8 against the real QC-Link.
 *
 * These read whatever the token's first project holds, so a case that needs data it does not have
 * returns early rather than failing — the shape assertions still run on every project. The unit tests
 * beside each tool pin the behaviour against fixed QC-Link payloads; these prove the real payloads
 * still have that shape.
 */
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

interface PageOf<T> { items: T[]; total: number; hasMore: boolean; more: string }
type Row = Record<string, unknown>;

const firstProjectId = async (): Promise<string | undefined> => {
    const projects = JSON.parse(await call('list_projects')) as PageOf<{ id: string }>;
    return projects.items[0]?.id;
};

const expectRefusal = ({ isError, text }: { isError: boolean; text: string }): void => {
    expect(isError).toBe(true);
    expect(text).toContain('QC-Link did not return data');
    expect(text).toContain('not an empty result');
};

describe('FR-4: requirement tools against a real QC-Link', () => {
    it('[FR-4] AC-4.1, AC-4.2 / FC-MCP-17, 18: lists requirements, and one reads with its linked cases', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const page = JSON.parse(await call('list_requirements', { projectId })) as PageOf<Row>;
        expect(typeof page.total).toBe('number');
        expect(page.total).toBeGreaterThanOrEqual(page.items.length);
        for (const item of page.items) expect(typeof item.id).toBe('string');
        if (page.items.length === 0) return;

        const detail = JSON.parse(
            await call('get_requirement', { projectId, requirementId: page.items[0]!.id })
        ) as Row;
        expect(detail.id).toBe(page.items[0]!.id);
        expect(Array.isArray(detail.coveredBy)).toBe(true);
    });

    it('[FR-4] AC-4.3 / FC-MCP-19: an uncovered requirement really has no linked test case', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const page = JSON.parse(await call('list_uncovered_requirements', { projectId })) as PageOf<{ id: string }>;
        expect(page.total).toBeGreaterThanOrEqual(page.items.length);
        if (page.items.length === 0) return;

        const detail = JSON.parse(
            await call('get_requirement', { projectId, requirementId: page.items[0]!.id })
        ) as { coveredBy: unknown[] };
        expect(detail.coveredBy).toEqual([]);
    });

    it('[FR-4] AC-4.4 / FC-MCP-20: a requirement id that is not in the project is refused, not resolved', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        expectRefusal(await callResult('get_requirement', { projectId, requirementId: UNKNOWN_ID }));
    });

    it('[FR-4] FC-MCP-17: a requirement text search is applied by QC-Link — or, on a QC-Link before contract 1.1, said to be unsupported', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        if (!supportsFeature(serverContract, 'requirementSearch')) {
            const text = await call('list_requirements', { projectId, search: 'anything' });
            expect(text).toMatch(/cannot search requirements by text/i);
            return;
        }

        const all = JSON.parse(await call('list_requirements', { projectId })) as PageOf<Row>;
        const target = all.items.find((item) => typeof item.title === 'string' && item.title.length > 0);
        if (!target) return;

        // Searching for one requirement's own title finds it, and the total counts matches only.
        const hits = JSON.parse(await call('list_requirements', { projectId, search: String(target.title) })) as PageOf<Row>;
        expect(hits.items.map((item) => item.id)).toContain(target.id);
        expect(hits.total).toBeLessThanOrEqual(all.total);

        const none = JSON.parse(await call('list_requirements', { projectId, search: 'zz-no-such-text-7f3a9c' })) as PageOf<Row>;
        expect(none.total).toBe(0);
    });
});

describe('FR-5: test folders and cases against a real QC-Link', () => {
    it('[FR-5] AC-5.1 / FC-MCP-21: every folder\'s parent is a folder of the same project', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const page = JSON.parse(await call('list_test_folders', { projectId, pageSize: 100 })) as PageOf<Row>;
        expect(page.total).toBeGreaterThanOrEqual(page.items.length);
        if (page.hasMore) return;

        const ids = new Set(page.items.map((folder) => folder.id));
        for (const folder of page.items) {
            if (folder.parentId !== undefined) expect(ids.has(folder.parentId)).toBe(true);
        }
    });

    it('[FR-5] AC-5.2 / FC-MCP-22, FR-10: a one-item page reports QC-Link\'s total, not 1', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const all = JSON.parse(await call('list_test_cases', { projectId, pageSize: 100 })) as PageOf<Row>;
        const one = JSON.parse(await call('list_test_cases', { projectId, pageSize: 1 })) as PageOf<Row>;

        expect(one.total).toBe(all.total);
        expect(one.hasMore).toBe(all.total > 1);
        for (const item of one.items) {
            expect(typeof item.id).toBe('string');
            expect(typeof item.title).toBe('string');
        }
    });

    it('[FR-5] AC-5.3 / FC-MCP-23: one case reads with an ordered step list and its requirements', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const page = JSON.parse(await call('list_test_cases', { projectId })) as PageOf<{ id: string }>;
        if (page.items.length === 0) return;

        const detail = JSON.parse(
            await call('get_test_case', { projectId, testCaseId: page.items[0]!.id })
        ) as { steps: Array<{ step: number; action: string }>; coversRequirements: unknown[] };
        expect(Array.isArray(detail.coversRequirements)).toBe(true);
        detail.steps.forEach((step, index) => {
            expect(step.step).toBe(index + 1);
            // A blank action is what QC-Link's legacy step string yields for structured steps.
            expect(step.action.length).toBeGreaterThan(0);
        });
    });

    it('[FR-5] AC-5.4 / FC-MCP-24: a case that is not there is refused, not returned empty', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        expectRefusal(await callResult('get_test_case', { projectId, testCaseId: UNKNOWN_ID }));
    });
});

describe('FR-6: test cycles against a real QC-Link', () => {
    it('[FR-6] AC-6.1, AC-6.2, AC-6.3 / FC-MCP-25…27: a cycle reads with its executions and counts covering all of them', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const cycles = JSON.parse(await call('list_test_cycles', { projectId })) as PageOf<Row>;
        expect(cycles.total).toBeGreaterThanOrEqual(cycles.items.length);
        if (cycles.items.length === 0) return;
        expect(typeof cycles.items[0]!.name).toBe('string');

        const view = JSON.parse(
            await call('get_test_cycle', { projectId, cycleId: cycles.items[0]!.id, pageSize: 5 })
        ) as {
            executionsTotal: number;
            executionsShown: number;
            resultCounts: Record<string, number>;
            countsCoverAllExecutions: boolean;
            executions: Array<{ testCase: Row; result?: string }>;
        };
        const counted = Object.values(view.resultCounts).reduce((sum, n) => sum + n, 0);

        expect(view.executionsShown).toBeLessThanOrEqual(5);
        expect(view.countsCoverAllExecutions).toBe(true);
        expect(counted).toBe(view.executionsTotal);
        for (const execution of view.executions) expect(execution.testCase).toBeDefined();
    });

    it('[FR-6] a cycle that is not there is refused, not shown as a cycle with no executions', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        expectRefusal(await callResult('get_test_cycle', { projectId, cycleId: UNKNOWN_ID }));
    });
});

describe('FR-7: issues against a real QC-Link', () => {
    it('[FR-7] AC-7.1 / FC-MCP-28: each issue carries its status name and category, not an object', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const page = JSON.parse(await call('list_issues', { projectId })) as PageOf<Row>;
        expect(page.total).toBeGreaterThanOrEqual(page.items.length);
        for (const item of page.items) {
            if (item.status !== undefined) expect(typeof item.status).toBe('string');
            if (item.statusCategory !== undefined) expect(['new', 'in_progress', 'closed']).toContain(item.statusCategory);
        }
    });

    it('[FR-7] AC-7.3 / FC-MCP-30: "open only" is not answered with every issue', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const text = await call('list_issues', { projectId, openOnly: true });
        if (!supportsFeature(serverContract, 'issueStatusCategory')) {
            expect(text).toMatch(/cannot narrow issues by status/i);
            return;
        }

        // Narrowed at QC-Link: nothing closed comes back, and the total is no larger than all issues.
        const open = JSON.parse(text) as PageOf<Row>;
        const all = JSON.parse(await call('list_issues', { projectId })) as PageOf<Row>;
        for (const item of open.items) expect(item.statusCategory).not.toBe('closed');
        expect(open.total).toBeLessThanOrEqual(all.total);

        const closed = JSON.parse(await call('list_issues', { projectId, statusCategory: ['closed'] })) as PageOf<Row>;
        for (const item of closed.items) expect(item.statusCategory).toBe('closed');
    });

    it('[FR-7] AC-7.2 / FC-MCP-29: one issue reads with its linked test cases; an unknown one is refused', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        expectRefusal(await callResult('get_issue', { issueId: UNKNOWN_ID }));

        const page = JSON.parse(await call('list_issues', { projectId })) as PageOf<{ id: string }>;
        if (page.items.length === 0) return;
        const detail = JSON.parse(await call('get_issue', { issueId: page.items[0]!.id })) as Row;
        expect(Array.isArray(detail.linkedTestCases)).toBe(true);
    });
});

describe('FR-8: search against a real QC-Link', () => {
    it('[FR-8] AC-8.1 / FC-MCP-31: a test case is found by its own key, labelled as a test case', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const cases = JSON.parse(await call('list_test_cases', { projectId })) as PageOf<{ id: string; key?: string }>;
        const target = cases.items.find((item) => item.key);
        if (!target) return;

        const view = JSON.parse(await call('search_project', { projectId, query: target.key! })) as {
            testCases: Array<{ kind: string; id: string }>;
            requirements: unknown;
        };
        expect(view.testCases).toContainEqual(expect.objectContaining({ kind: 'test_case', id: target.id }));
        if (supportsFeature(serverContract, 'requirementSearch')) {
            expect(Array.isArray(view.requirements)).toBe(true);
        } else {
            expect(String(view.requirements)).toMatch(/not searched/i);
        }
    });

    it('[FR-8] AC-8.2 / FC-MCP-32: a search matching nothing is an explicit empty result, not a refusal', async () => {
        const projectId = await firstProjectId();
        if (!projectId) return;

        const text = await call('search_project', { projectId, query: 'zz-no-such-text-7f3a9c' });
        const view = JSON.parse(text) as { totalFound: number; note: string };

        expect(view.totalFound).toBe(0);
        expect(view.note).toContain('not a refusal');
    });
});
