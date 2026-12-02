import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { withChecksum } from '../../src/client/token.js';
import { textOf } from './liveClient.js';

/**
 * Gate 4 for feature 124 — token handling, driven through a real MCP client over stdio against a
 * QC-Link stand-in that answers exactly the shapes the backend serves (spec section 8).
 *
 * The server process is the real one (`src/index.ts`); only QC-Link is faked, because the cases here
 * need QC-Link to answer differently from a healthy one (401, 500, an old contract, a hostile
 * `/.well-known`). Whether the real QC-Link agrees is gate 8, walked separately.
 */
const TOKEN = withChecksum(`qclp_${'deadbeef'.repeat(8)}`);
const FOREIGN_RUN = TOKEN.slice(12, 40);

interface Seen {
    readonly method: string;
    readonly url: string;
    readonly authorization: string | undefined;
}

interface FakeOptions {
    readonly contract?: string;
    readonly introspection?: { status: number; body?: unknown };
    readonly wellKnown?: Record<string, unknown> | 404;
    readonly projects?: { status: number; body: unknown };
}

const introspectionBody = (overrides: Record<string, unknown> = {}): unknown => ({
    success: true,
    data: {
        tokenId: 't-1',
        name: 'MCP laptop',
        permission: 'read_write',
        companyId: 'c-1',
        companyName: 'Acme Ltd',
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        createdAt: new Date().toISOString(),
        isLegacy: false,
        status: 'active',
        owner: { id: 'u-1', email: 'qa@example.com', firstName: 'Quinn', lastName: 'Ayres', role: 'qa_engineer' },
        ...overrides,
    },
});

const servers: Server[] = [];
const clients: Client[] = [];

const fakeQcLink = async (options: FakeOptions = {}): Promise<{ origin: string; seen: Seen[] }> => {
    const seen: Seen[] = [];
    const server = createServer((request: IncomingMessage, response) => {
        seen.push({ method: request.method ?? '', url: request.url ?? '', authorization: request.headers.authorization });
        const send = (status: number, body: unknown): void => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(body));
        };
        if (request.url === '/api/version') return send(200, { success: true, data: { apiVersion: options.contract ?? '2.5' } });
        if (request.url === '/.well-known/qc-link.json') {
            return options.wellKnown === 404 || options.wellKnown === undefined
                ? send(404, { message: 'Not found' })
                : send(200, options.wellKnown);
        }
        if (request.url === '/api/v1/users/me/tokens/current') {
            const answer = options.introspection ?? { status: 200, body: introspectionBody() };
            return send(answer.status, answer.body ?? {});
        }
        if (request.url?.startsWith('/api/v1/projects')) {
            const answer = options.projects ?? { status: 200, body: { data: [], total: 0 } };
            return send(answer.status, answer.body);
        }
        return send(404, { message: 'Not found' });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
};

interface Launch {
    readonly client: Client;
    readonly connected: Promise<void>;
    readonly stderr: () => string;
}

const launch = (env: Record<string, string>): Launch => {
    const transport = new StdioClientTransport({
        command: 'npx',
        args: ['tsx', 'src/index.ts'],
        env: { PATH: process.env.PATH ?? '', ...env },
        stderr: 'pipe',
    });
    let errors = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
        errors += chunk.toString();
    });
    const client = new Client({ name: 'token-harness', version: '1.0.0' });
    clients.push(client);
    return { client, connected: client.connect(transport), stderr: (): string => errors };
};

const refusedToStart = async (run: Launch): Promise<string> => {
    await expect(run.connected).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return run.stderr();
};

afterEach(async () => {
    for (const client of clients.splice(0)) await client.close().catch(() => undefined);
    for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

describe('FR-2, FR-3: the server learns and states what the token is', () => {
    it('[FR-2] AC-2.1 AC-2.2 AC-2.3 NFR-1 FC-TOK-47 FC-TOK-48 FC-TOK-49: report and instructions state the facts; no token, no email', async () => {
        const fake = await fakeQcLink({ wellKnown: { name: 'QC-Link Test', id: 'abc' } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        const instructions = run.client.getInstructions() ?? '';
        for (const text of [run.stderr(), instructions]) {
            for (const part of ['QC-Link Test', 'Quinn Ayres', 'qa_engineer', 'Acme Ltd', 'read-write']) {
                expect(text).toContain(part);
            }
            expect(text).not.toContain('qa@example.com');
            expect(text).not.toContain(FOREIGN_RUN);
        }
        // NFR-2: discovery, version, introspection - nothing else at startup.
        expect(fake.seen.map((request) => request.url)).toEqual([
            '/.well-known/qc-link.json',
            '/api/version',
            '/api/v1/users/me/tokens/current',
        ]);
        // AC-8.8: only introspection carries the token.
        expect(fake.seen.map((request) => request.authorization !== undefined)).toEqual([false, false, true]);
    }, 60_000);

    it('[FR-3] AC-3.1 AC-3.2 FC-TOK-54 FC-TOK-55: a token ending in 3 days warns in the report and instructions, never in tool results', async () => {
        const endsSoon = new Date(Date.now() + 3 * 86_400_000).toISOString();
        const fake = await fakeQcLink({ introspection: { status: 200, body: introspectionBody({ expiresAt: endsSoon, createdAt: undefined }) } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        expect(run.stderr()).toMatch(/warning: This token ends/);
        expect(run.client.getInstructions()).toMatch(/Warning: This token ends/);

        const result = await run.client.callTool({ name: 'list_projects', arguments: {} });
        expect(textOf(result)).not.toMatch(/This token ends/);
    }, 60_000);

    it.each(['1.0', '1.4', '2.0', '2.4'])(
        '[FR-2] AC-2.4 AC-9.2 FC-TOK-50: contract %s - no introspection call, starts, says permission and expiry are unknown',
        async (contract) => {
            const fake = await fakeQcLink({ contract });
            const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
            await run.connected;

            expect(fake.seen.some((request) => request.url.includes('/tokens/current'))).toBe(false);
            expect(run.stderr()).toMatch(/permission and expiry are unknown/);
            expect(run.stderr()).toContain('contract 2.5');
            expect(run.stderr()).toContain(`speaks API contract ${contract}`);
            expect((await run.client.listTools()).tools.length).toBeGreaterThan(0);
        },
        60_000
    );

    it('[FR-2] AC-2.5 FC-TOK-51: introspection 500 starts and says the token could not be verified', async () => {
        const fake = await fakeQcLink({ introspection: { status: 500, body: { message: 'boom' } } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        expect(run.stderr()).toMatch(/could not be verified/);
        expect(run.stderr()).not.toMatch(/warning: This token ends/);
    }, 60_000);

    it('[FR-2] AC-2.6 TD-7 FC-TOK-52: introspection 401 refuses to start with the rejected message and no token', async () => {
        const fake = await fakeQcLink({ introspection: { status: 401, body: { success: false, message: 'Invalid or expired token' } } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });

        const stderr = await refusedToStart(run);

        expect(stderr).toMatch(/cannot start/);
        expect(stderr).toMatch(/rejected the configured token and does not say why/);
        expect(stderr).not.toContain(FOREIGN_RUN);
    }, 60_000);

    it('[FR-2] AC-2.7 FC-TOK-53: a Legacy token is flagged with its end date', async () => {
        const fake = await fakeQcLink({ introspection: { status: 200, body: introspectionBody({ isLegacy: true }) } });
        const legacy = `qclp_${'deadbeef'.repeat(8)}`;
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: legacy });
        await run.connected;

        expect(run.stderr()).toMatch(/Legacy token/);
    }, 60_000);
});

describe('FR-1: a malformed token never reaches QC-Link', () => {
    it('[FR-1] AC-1.2 AC-1.5 NFR-1 FC-TOK-9 FC-TOK-10: a cut-short token exits non-zero, makes no request, and is not echoed', async () => {
        const fake = await fakeQcLink();
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN.slice(0, -8) });

        const stderr = await refusedToStart(run);

        expect(stderr).toMatch(/cannot start/);
        expect(stderr).toMatch(/cut short/);
        expect(stderr).not.toContain(FOREIGN_RUN);
        expect(fake.seen).toEqual([]);
    }, 60_000);
});

describe('FR-8: addresses and discovery', () => {
    it('[FR-8] AC-8.2 AC-8.5 AC-8.8 FC-TOK-14 FC-TOK-17 FC-TOK-22: only QC_LINK_URL; a hostile advertised API is a warning and never receives the token', async () => {
        const hostile = await fakeQcLink();
        const fake = await fakeQcLink({ wellKnown: { name: 'QC-Link Test', apiUrl: `${hostile.origin}/api/v1` } });
        const run = launch({ QC_LINK_URL: fake.origin, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        expect(run.stderr()).toMatch(/warning: QC-Link advertises its API at/);
        expect(hostile.seen).toEqual([]);
        expect(fake.seen.some((request) => request.url === '/api/v1/users/me/tokens/current')).toBe(true);
    }, 60_000);

    it('[FR-8] AC-8.7 FC-TOK-20: no well-known at all does not fail startup and says QC-Link did not describe itself', async () => {
        const fake = await fakeQcLink();
        const run = launch({ QC_LINK_URL: fake.origin, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        expect(run.stderr()).toMatch(/did not describe itself/);
        expect(run.stderr()).toMatch(/assuming \/api\/v1/);
    }, 60_000);

    it('[FR-8] AC-8.4 FC-TOK-16: neither address variable set names both', async () => {
        const run = launch({ QC_LINK_TOKEN: TOKEN });

        const stderr = await refusedToStart(run);

        expect(stderr).toContain('QC_LINK_API_URL');
        expect(stderr).toContain('QC_LINK_URL');
    }, 60_000);
});

describe('FR-5, FR-6: refusals through a tool call', () => {
    it('[FR-5] AC-5.2 AC-5.5 FC-TOK-34: a 401 on a later call is an error result saying rejected, not an empty list', async () => {
        const fake = await fakeQcLink({ projects: { status: 401, body: { success: false, message: 'Invalid or expired token' } } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        const result = (await run.client.callTool({ name: 'list_projects', arguments: {} })) as { isError?: boolean };

        expect(result.isError).toBe(true);
        expect(textOf(result)).toMatch(/rejected the configured token/);
        expect(textOf(result)).not.toContain(FOREIGN_RUN);
    }, 60_000);

    it('[FR-6] AC-6.1 FC-TOK-35: a 403 TOKEN_READ_ONLY is an error result naming the read permission', async () => {
        const fake = await fakeQcLink({ projects: { status: 403, body: { success: false, code: 'TOKEN_READ_ONLY', message: 'x' } } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        const result = (await run.client.callTool({ name: 'list_projects', arguments: {} })) as { isError?: boolean };

        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('Reason: token_read_only');
    }, 60_000);

    it('[FR-6] AC-6.3 FC-TOK-37: a plain 403 stays a role refusal and is not described as a token problem', async () => {
        const fake = await fakeQcLink({ projects: { status: 403, body: { success: false, message: 'Insufficient permissions' } } });
        const run = launch({ QC_LINK_API_URL: `${fake.origin}/api/v1`, QC_LINK_TOKEN: TOKEN });
        await run.connected;

        const result = (await run.client.callTool({ name: 'list_projects', arguments: {} })) as { isError?: boolean };

        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('Reason: refused');
        expect(textOf(result)).not.toMatch(/token's permission/);
    }, 60_000);
});
