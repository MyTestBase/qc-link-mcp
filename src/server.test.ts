import { describe, it, expect, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
import { buildServer, toCallToolResult, SERVER_VERSION } from './server.js';
import { TOOL_REGISTRY } from './tools/registry.js';
import { refusal } from './tools/types.js';
import { classifyFailure, malformedResponse, unavailable, type QcLinkFailure, type QcLinkResult } from './client/errors.js';
import type { QcLinkClient } from './client/QcLinkClient.js';
import { fakeClient, ok } from '../tests/support/fakeClient.js';

/**
 * FR-2 / hard rule 5 at the protocol layer — issue #17.
 *
 * The tool tests prove a tool returns a refusal. These prove what an MCP client **receives**: every
 * refusal kind arrives as an error result (`isError: true`) with its explanation intact, and data
 * never does. They drive `buildServer` through a real MCP `Client` over an in-memory transport, so
 * the tool schema and the SDK's result handling are both in the path — a unit test of a handler
 * alone would skip exactly the layer this bug lived in.
 */

interface CallResult {
    readonly isError?: boolean;
    readonly content: Array<{ type: string; text?: string }>;
}

const clients: Client[] = [];

afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
});

const connect = async (qcLink: QcLinkClient): Promise<Client> => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await buildServer(qcLink).connect(serverSide);
    const client = new Client({ name: 'refusal-harness', version: '1.0.0' });
    await client.connect(clientSide);
    clients.push(client);
    return client;
};

const call = async (client: Client, name: string, args: Record<string, unknown>): Promise<CallResult> =>
    (await client.callTool({ name, arguments: args })) as CallResult;

const textOf = (result: CallResult): string => result.content.map((part) => part.text ?? '').join('\n');

/** A QC-Link that answers every request with the same failure. */
const alwaysFailing = (failure: QcLinkFailure): QcLinkClient => {
    const answer: QcLinkResult<unknown> = { ok: false, failure };
    return {
        get: async (): Promise<QcLinkResult<unknown>> => answer,
        supports: (): boolean => true,
        address: 'http://qc.local/api/v1',
    } as unknown as QcLinkClient;
};

/** The smallest valid arguments for a tool: every required field filled, nothing optional. */
const minimalArgs = (tool: (typeof TOOL_REGISTRY)[number]): Record<string, unknown> => {
    const args: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(tool.schema.shape)) {
        if (field.isOptional()) continue;
        args[key] = key === 'path' ? '/anything' : 'x';
    }
    // get_test_case takes one of two optional identifiers (FR-5 AC-5.5), so neither is "required" above.
    if (tool.name === 'get_test_case') args.testCaseId = 'x';
    // get_execution_history takes a case, or a cycle with an execution (feature 144 FR-2).
    if (tool.name === 'get_execution_history') args.testCaseId = 'x';
    return args;
};

/** Every failure kind QC-Link can produce, with the status or cause that produces it. */
const FAILURES: ReadonlyArray<readonly [string, QcLinkFailure]> = [
    ['unauthenticated', classifyFailure(401)],
    ['refused', classifyFailure(403, 'Insufficient permissions')],
    ['not_found', classifyFailure(404, 'Issue not found')],
    ['conflict', classifyFailure(409)],
    ['redirected', classifyFailure(302)],
    ['rate_limited', classifyFailure(429)],
    ['server_error', classifyFailure(500)],
    ['unavailable', unavailable('http://qc.local/api/v1', 'connect ECONNREFUSED')],
    ['malformed_response', malformedResponse('JSON')],
];

describe('FR-2: a refusal reaches the MCP client as an error result (issue #17)', () => {
    for (const [kind, failure] of FAILURES) {
        it(`[FR-2] AC-2.2: a "${kind}" refusal is isError: true and keeps its explanation`, async () => {
            expect(failure.kind).toBe(kind);
            const client = await connect(alwaysFailing(failure));

            const result = await call(client, 'get_issue', { issueId: 'is-x' });

            expect(result.isError).toBe(true);
            const text = textOf(result);
            expect(text).toContain(`Reason: ${kind}`);
            expect(text).toContain(failure.message);
            expect(text).toContain('This is not an empty result');
        });
    }

    it('[FR-2] AC-2.2: an "unsupported" refusal — a question QC-Link cannot answer — is isError: true and keeps its explanation', async () => {
        const { client: qcLink, calls } = fakeClient({});
        const client = await connect(qcLink);

        const result = await call(client, 'list_issues', { projectId: 'p1', openOnly: true, statusCategory: ['closed'] });

        expect(calls).toHaveLength(0);
        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('Reason: unsupported');
        expect(textOf(result)).toMatch(/either openOnly or statusCategory/i);
    });

    it('[FR-2] AC-2.2: every tool in the registry returns a 403 as isError: true — no tool can opt out', async () => {
        const client = await connect(alwaysFailing(classifyFailure(403)));

        for (const tool of TOOL_REGISTRY) {
            const result = await call(client, tool.name, minimalArgs(tool));

            expect({ tool: tool.name, isError: result.isError }).toEqual({ tool: tool.name, isError: true });
            expect(textOf(result)).toContain('Reason: refused');
        }
    });

    it('[FR-11] AC-11.3: an escape-hatch refusal is isError: true and carries QC-Link\'s message unchanged', async () => {
        const client = await connect(alwaysFailing(classifyFailure(403, 'Audit export requires super_admin')));

        const result = await call(client, 'qc_link_read', { path: '/audit/export' });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('Audit export requires super_admin');
    });

    it('[FR-6] a refused leg of a two-request tool is isError: true, not a cycle with no executions', async () => {
        const { client: qcLink } = fakeClient({
            '/projects/p1/test-cycles/cy-1': ok({ id: 'cy-1', name: 'Regression' }),
            '/projects/p1/test-cycles/cy-1/executions': { ok: false, failure: classifyFailure(403) },
        });
        const client = await connect(qcLink);

        const result = await call(client, 'get_test_cycle', { projectId: 'p1', cycleId: 'cy-1' });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('Reason: refused');
    });
});

describe('FR-2 / FC-MCP-46: data is never flagged as an error', () => {
    it('[FR-2] FC-MCP-46: a successful read is not isError', async () => {
        const { client: qcLink } = fakeClient({ '/issues/is-1': ok({ id: 'is-1', title: 'Checkout fails' }) });
        const client = await connect(qcLink);

        const result = await call(client, 'get_issue', { issueId: 'is-1' });

        expect(result.isError).toBeFalsy();
        expect(textOf(result)).toContain('Checkout fails');
    });

    it('[FR-2] FC-MCP-46: a genuinely empty collection is a success, not an error', async () => {
        const { client: qcLink } = fakeClient({ '/projects': ok({ data: [], total: 0 }) });
        const client = await connect(qcLink);

        const result = await call(client, 'list_projects', {});

        expect(result.isError).toBeFalsy();
        expect(textOf(result)).toContain('not a refusal');
    });
});

describe('toCallToolResult', () => {
    it('[FR-2] maps a refusal to isError: true with the refusal text as content', () => {
        const output = refusal({ kind: 'refused', message: 'no access' });

        expect(toCallToolResult(output)).toEqual({ content: [{ type: 'text', text: output.text }], isError: true });
    });

    it('[FR-2] maps data to a result with no isError flag at all', () => {
        expect(toCallToolResult('{"id":"x"}')).toEqual({ content: [{ type: 'text', text: '{"id":"x"}' }] });
    });
});

describe('FR-12 / T5.3: the server reports the version it was published as', () => {
    // Gate 9 asks "which release is that machine on?" — the client's serverInfo is the answer, so it
    // must be the package's version, not a second copy that can drift from it.
    it('[FR-12] hands the MCP client package.json\'s version as serverInfo', async () => {
        const packaged = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
        const client = await connect(fakeClient({}));

        expect(SERVER_VERSION).toBe(packaged);
        expect(client.getServerVersion()).toEqual({ name: 'qc-link-mcp', version: packaged });
    });
});
