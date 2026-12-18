import { describe, it, expect, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildServer } from './server.js';
import { TOOL_REGISTRY } from './tools/registry.js';
import { WRITE_TOOL_REGISTRY, MAX_WRITE_TOOLS } from './tools/writeRegistry.js';
import { classifyFailure, type QcLinkResult } from './client/errors.js';
import type { QcLinkWriteClient } from './client/QcLinkWriteClient.js';
import { fakeClient } from '../tests/support/fakeClient.js';

/**
 * FR-1 / NFR-1 (feature 128) at the protocol layer: which tools an MCP client is **offered**, and what
 * it receives when QC-Link refuses a write. Driven through a real MCP `Client`, so the tool schemas the
 * model sees are in the path.
 */
const clients: Client[] = [];
afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
});

const refusing = (status: number, code?: string): QcLinkWriteClient => {
    const answer: QcLinkResult<unknown> = { ok: false, failure: classifyFailure(status, 'no', { code }) };
    return {
        get: async () => answer,
        post: async () => answer,
        put: async () => answer,
        delete: async () => answer,
        supports: () => true,
        address: 'http://qc.local/api/v1',
    } as unknown as QcLinkWriteClient;
};

const connect = async (writeClient?: QcLinkWriteClient): Promise<Client> => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await buildServer(fakeClient({}).client, undefined, writeClient).connect(serverSide);
    const client = new Client({ name: 'write-harness', version: '1.0.0' });
    await client.connect(clientSide);
    clients.push(client);
    return client;
};

describe('FR-1: write tools are offered only to a read-write token', () => {
    it('[FR-1] AC-1.2: with no write client (a read token, or an unknown permission) the server advertises the read tools only', async () => {
        const names = (await (await connect()).listTools()).tools.map((tool) => tool.name);

        expect(names).toEqual(TOOL_REGISTRY.map((tool) => tool.name));
        for (const tool of WRITE_TOOL_REGISTRY) expect(names).not.toContain(tool.name);
    });

    it('[FR-1] AC-1.1: with a write client the server advertises the write tools in addition to the read tools', async () => {
        const names = (await (await connect(refusing(403))).listTools()).tools.map((tool) => tool.name);

        for (const tool of [...TOOL_REGISTRY, ...WRITE_TOOL_REGISTRY]) expect(names).toContain(tool.name);
    });

    it('[FR-6] AC-6.1: every write tool returns a 403 as an error result carrying the reason, never as data', async () => {
        const client = await connect(refusing(403));
        const args: Record<string, Record<string, unknown>> = {
            create_test_cycle: { projectId: 'p1', name: 'x', folderId: 'f1' },
            update_test_cycle_status: { projectId: 'p1', cycleId: 'c1', status: 'completed' },
            duplicate_test_cycle: { projectId: 'p1', cycleId: 'c1', name: 'x' },
            update_test_cycle_cases: { projectId: 'p1', cycleId: 'c1', dropTestCaseKeys: ['K-1'] },
            record_test_results: { projectId: 'p1', cycleId: 'c1', results: [{ testCaseKey: 'K-1', status: 'pass' }] },
            set_cycle_results_by_filter: { projectId: 'p1', cycleId: 'c1', status: 'skipped' },
            create_test_case: { projectId: 'p1', title: 'x' },
            update_test_case: { projectId: 'p1', testCaseId: 't1', priority: 'low' },
            define_custom_field: { projectId: 'p1', fieldName: 'Persona', fieldType: 'text' },
            link_test_case_requirements: { projectId: 'p1', testCaseId: 't1', action: 'add', requirements: ['11111111-1111-1111-1111-111111111111'] },
            sync_test_cases: { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'x' }] },
            link_test_case_issues: { projectId: 'p1', testCaseId: 't1', action: 'add', issueIds: ['11111111-1111-1111-1111-111111111111'] },
            create_shared_step: { projectId: 'p1', name: 'Log in', steps: [{ action: 'Open the app' }] },
            update_shared_step: { projectId: 'p1', name: 'Log in', steps: [{ action: 'Open the app' }] },
            delete_shared_step: { projectId: 'p1', id: '11111111-2222-4333-8444-555555555555', confirmName: 'Log in' },
            link_automation: { projectId: 'p1', testCaseId: 't1', repo: 'innago-playwright', caseId: 'TC-PO-EXP-0015' },
            unlink_automation: { projectId: 'p1', testCaseId: 't1', repo: 'innago-playwright', caseId: 'TC-PO-EXP-0015' },
            verify_automation_links: { projectId: 'p1' },
            create_cycle_report_share: { projectId: 'p1', cycleId: 'c1' },
        };

        for (const tool of WRITE_TOOL_REGISTRY) {
            const result = (await client.callTool({ name: tool.name, arguments: args[tool.name] ?? {} })) as { isError?: boolean; content: Array<{ text?: string }> };

            expect({ tool: tool.name, isError: result.isError }).toEqual({ tool: tool.name, isError: true });
            expect(result.content.map((c) => c.text ?? '').join(' ')).toContain('Reason: refused');
        }
    });
});

describe('NFR-1: a write cannot happen by accident', () => {
    it('[NFR-1] AC-6.4: exactly two write tools delete — delete_shared_step (135) and unlink_automation (136, one link) — and no other name, schema key or sibling does', () => {
        const ALLOWED = ['delete_shared_step', 'unlink_automation'];
        const deleting = WRITE_TOOL_REGISTRY.filter((tool) => /delete|remove|destroy|purge|unlink/i.test(tool.name));
        expect(deleting.map((tool) => tool.name)).toEqual(ALLOWED);
        for (const tool of WRITE_TOOL_REGISTRY) {
            expect(Object.keys(tool.schema.shape).join(' '), tool.name).not.toMatch(/delete|remove|purge|unlink/i);
        }
        // Each says exactly what it removes, and neither can reach a case: the one that deletes a group says so, and the
        // one that removes a link says it is one link and never a case (the write client's allowlist is the code boundary).
        expect(WRITE_TOOL_REGISTRY.find((tool) => tool.name === 'delete_shared_step')?.description).toContain('Apart from unlink_automation');
        expect(WRITE_TOOL_REGISTRY.find((tool) => tool.name === 'unlink_automation')?.description).toContain('ONE automation link');
    });

    it('[NFR-1] AC-6.4: there are 19 write tools (feature 136 added three, feature 150 one, feature 151 one, NFR-3), and the shared step and automation tools are among them', () => {
        expect(WRITE_TOOL_REGISTRY).toHaveLength(19);
        expect(WRITE_TOOL_REGISTRY).toHaveLength(MAX_WRITE_TOOLS);
        for (const name of ['create_shared_step', 'update_shared_step', 'delete_shared_step', 'link_automation', 'unlink_automation', 'verify_automation_links']) {
            expect(WRITE_TOOL_REGISTRY.map((tool) => tool.name)).toContain(name);
        }
    });

    it('[NFR-1] AC-7.3: every write tool says in its description that it changes QC-Link', () => {
        for (const tool of WRITE_TOOL_REGISTRY) expect(tool.description, tool.name).toMatch(/^CHANGES QC-LINK:/);
        for (const tool of TOOL_REGISTRY) expect(tool.description, tool.name).not.toMatch(/^CHANGES QC-LINK/);
    });

    it('[NFR-1] the write group is bounded on its own and shares no name with the read group', () => {
        expect(WRITE_TOOL_REGISTRY.length).toBeLessThanOrEqual(MAX_WRITE_TOOLS);
        const read = new Set(TOOL_REGISTRY.map((tool) => tool.name));
        for (const tool of WRITE_TOOL_REGISTRY) expect(read.has(tool.name), tool.name).toBe(false);
        expect(new Set(WRITE_TOOL_REGISTRY.map((tool) => tool.name)).size).toBe(WRITE_TOOL_REGISTRY.length);
    });

    it('[NFR-1] every write tool rejects a non-object argument payload outright', () => {
        for (const tool of WRITE_TOOL_REGISTRY) {
            expect(tool.schema.safeParse('x').success, tool.name).toBe(false);
            expect(tool.schema.safeParse(null).success, tool.name).toBe(false);
        }
    });
});
