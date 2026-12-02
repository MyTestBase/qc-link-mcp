import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildServer, start } from './server.js';
import { QcLinkClient } from './client/QcLinkClient.js';
import { withChecksum } from './client/token.js';

// start() ends by connecting the stdio transport, which would take over this process's stdin/stdout.
// The transport is replaced by a no-op; everything before it is the real startup sequence.
vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
    StdioServerTransport: class {
        async start(): Promise<void> {}
        async close(): Promise<void> {}
        async send(): Promise<void> {}
    },
}));

const TOKEN = withChecksum(`qclp_${'feedface'.repeat(8)}`);
let stderr: string[] = [];

beforeEach(() => {
    stderr = [];
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string) => {
        stderr.push(String(chunk));
        return true;
    }) as typeof process.stderr.write);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const stubQcLink = (introspection: Response, contract = '2.5', wellKnown: Response = new Response('{}', { status: 404 })): string[] => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', (async (input: string | URL) => {
        const url = String(input);
        seen.push(url);
        if (url.endsWith('/.well-known/qc-link.json')) return wellKnown.clone();
        if (url.endsWith('/api/version')) return new Response(JSON.stringify({ success: true, data: { apiVersion: contract } }));
        if (url.endsWith('/users/me/tokens/current')) return introspection.clone();
        return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch);
    return seen;
};

const configure = (extra: Record<string, string> = {}): void => {
    vi.stubEnv('QC_LINK_API_URL', 'http://qc.local:3000/api/v1');
    vi.stubEnv('QC_LINK_TOKEN', TOKEN);
    for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
};

const introspectionOk = (overrides: Record<string, unknown> = {}): Response =>
    new Response(
        JSON.stringify({
            success: true,
            data: {
                name: 'MCP laptop',
                permission: 'read',
                companyName: 'Acme Ltd',
                expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
                isLegacy: false,
                owner: { firstName: 'Quinn', lastName: 'Ayres', role: 'qa_engineer', email: 'qa@example.com' },
                ...overrides,
            },
        })
    );

describe('FR-2, FR-3, TD-7, TD-12: the startup sequence', () => {
    it('[FR-2] AC-2.1 AC-2.2 FC-TOK-47 FC-TOK-48: a 2.5 QC-Link is asked once and the report states the facts, with no email', async () => {
        configure();
        const seen = stubQcLink(introspectionOk());

        const result = await start();

        expect(result.started).toBe(true);
        expect(seen.filter((url) => url.endsWith('/tokens/current'))).toHaveLength(1);
        const text = stderr.join('');
        for (const part of ['Quinn Ayres', 'qa_engineer', 'Acme Ltd', 'read-only']) expect(text).toContain(part);
        expect(text).not.toContain('qa@example.com');
        expect(text).not.toContain(TOKEN.slice(10, 30));
    });

    it('[FR-2] AC-2.4 AC-9.2 FC-TOK-50: below 2.5 introspection is never called and the report says why', async () => {
        configure();
        const seen = stubQcLink(introspectionOk(), '2.4');

        const result = await start();

        expect(result.started).toBe(true);
        expect(seen.some((url) => url.endsWith('/tokens/current'))).toBe(false);
        expect(stderr.join('')).toMatch(/predates token introspection/);
    });

    it('[FR-2] AC-2.5 FC-TOK-51: a 500 starts as unverified', async () => {
        configure();
        stubQcLink(new Response('', { status: 500 }));

        expect((await start()).started).toBe(true);
        expect(stderr.join('')).toMatch(/could not be verified/);
    });

    it('[FR-2] AC-2.6 TD-7 FC-TOK-52: a 401 refuses to start with the rejected message', async () => {
        configure();
        stubQcLink(new Response('', { status: 401 }));

        const result = await start();

        expect(result.started).toBe(false);
        expect(result.reason).toMatch(/rejected the configured token and does not say why/);
        expect(stderr.join('')).toMatch(/cannot start/);
    });

    it('[FR-2] an unreachable introspection refuses to start with a connection message', async () => {
        configure();
        vi.stubGlobal('fetch', (async (input: string | URL) => {
            const url = String(input);
            if (url.endsWith('/api/version')) return new Response(JSON.stringify({ data: { apiVersion: '2.5' } }));
            if (url.endsWith('/tokens/current')) throw new Error('connect ECONNREFUSED');
            return new Response('', { status: 404 });
        }) as unknown as typeof fetch);

        const result = await start();

        expect(result.started).toBe(false);
        expect(result.reason).toMatch(/not an authentication problem/);
    });

    it('[FR-1] AC-1.2 FC-TOK-9: a malformed token makes no request at all', async () => {
        configure({ QC_LINK_TOKEN: TOKEN.slice(0, -8) });
        const seen = stubQcLink(introspectionOk());

        const result = await start();

        expect(result.started).toBe(false);
        expect(seen).toEqual([]);
        expect(result.reason).toMatch(/cut short/);
    });

    it('[FR-8] AC-8.2 FC-TOK-14: only QC_LINK_URL - discovered path on the configured origin, token page from discovery', async () => {
        vi.stubEnv('QC_LINK_API_URL', '');
        vi.stubEnv('QC_LINK_URL', 'http://qc.local:3000');
        vi.stubEnv('QC_LINK_TOKEN', TOKEN);
        const seen = stubQcLink(
            introspectionOk(),
            '2.5',
            new Response(JSON.stringify({ name: 'QC-Link Test', apiUrl: 'http://localhost:3000/api/v1', tokenCreationUrl: 'http://qc.local:5173/settings?tab=pat' }))
        );

        const result = await start();

        expect(result.started).toBe(true);
        expect(seen).toContain('http://qc.local:3000/api/v1/users/me/tokens/current');
        expect(stderr.join('')).toContain('QC-Link Test');
    });
});

describe('FR-2 TD-11: instructions reach the assistant through the MCP handshake', () => {
    it('[FR-2] AC-2.3 FC-TOK-49: buildServer passes the instructions text to a connecting client; none when absent', async () => {
        const qcLink = new QcLinkClient({ apiUrl: 'http://qc.local/api/v1', token: TOKEN }, '2.5');
        for (const instructions of ['QC-Link connection: as Quinn Ayres', undefined]) {
            const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
            await buildServer(qcLink, instructions).connect(serverSide);
            const client = new Client({ name: 'instructions-harness', version: '1.0.0' });
            await client.connect(clientSide);
            expect(client.getInstructions()).toBe(instructions);
            await client.close();
        }
    });
});
