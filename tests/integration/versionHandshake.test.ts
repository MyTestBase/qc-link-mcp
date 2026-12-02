import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { withChecksum } from '../../src/client/token.js';
import { TOOL_REGISTRY } from '../../src/tools/registry.js';

/**
 * Gate 4 for FR-12 — the startup handshake, driven through a real MCP client over stdio.
 *
 * The compatible case runs against the **real** QC-Link (`QC_LINK_API_URL`, default localhost). The
 * handshake is unauthenticated by design, so it needs no working token — which is also why it lives
 * apart from `readSurface.test.ts`.
 *
 * The incompatible and too-old cases need a QC-Link that answers differently from the real one, so
 * they stand up a one-route HTTP server on a free local port. What is under test is the server
 * process's behaviour — that it does not come up, and what it tells the person — not that server.
 */
/** A well-formed token (shape and checksum); the handshake is unauthenticated so it never needs to work. */
const HANDSHAKE_TOKEN = withChecksum(`qclp_${'ab'.repeat(32)}`);

const REAL_API_URL = process.env.QC_LINK_API_URL ?? 'http://localhost:3000/api/v1';

interface Launch {
    readonly client: Client;
    readonly connected: Promise<void>;
    readonly stderr: () => string;
}

const launch = (apiUrl: string, token: string = HANDSHAKE_TOKEN): Launch => {
    const transport = new StdioClientTransport({
        command: 'npx',
        args: ['tsx', 'src/index.ts'],
        env: { PATH: process.env.PATH ?? '', QC_LINK_API_URL: apiUrl, QC_LINK_TOKEN: token },
        stderr: 'pipe',
    });
    let errors = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
        errors += chunk.toString();
    });
    const client = new Client({ name: 'handshake-harness', version: '1.0.0' });
    return { client, connected: client.connect(transport), stderr: (): string => errors };
};

const servers: Server[] = [];
const clients: Client[] = [];

const fakeQcLink = async (status: number, body: unknown): Promise<string> => {
    const server = createServer((request, response) => {
        response.writeHead(request.url === '/api/version' ? status : 404, { 'content-type': 'application/json' });
        response.end(JSON.stringify(request.url === '/api/version' ? body : { message: 'Not found' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
};

/** An address nothing is listening on: bind a port, then let it go. */
const closedAddress = async (): Promise<string> => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    return `http://127.0.0.1:${port}/api/v1`;
};

/** The process exits on a failed handshake; give its last stderr line a moment to arrive. */
const refusedToStart = async (run: Launch): Promise<string> => {
    await expect(run.connected).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return run.stderr();
};

afterEach(async () => {
    for (const client of clients.splice(0)) await client.close().catch(() => undefined);
    for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

describe('FR-12: the startup handshake, through a real MCP client', () => {
    it('[FR-12] AC-12.1 / FC-MCP-1: against the real QC-Link, the handshake passes and every tool is advertised', async () => {
        const run = launch(REAL_API_URL, process.env.QC_LINK_TOKEN ?? HANDSHAKE_TOKEN);
        clients.push(run.client);
        await run.connected;

        const { tools } = await run.client.listTools();

        expect(tools.map((tool) => tool.name).sort()).toEqual(TOOL_REGISTRY.map((tool) => tool.name).sort());
        expect(run.stderr()).toMatch(/speaks API contract/);
    }, 60_000);

    it('[FR-12] AC-12.2 / FC-MCP-5: an incompatible QC-Link — both versions named, the action given, no tools served', async () => {
        const run = launch(await fakeQcLink(200, { success: true, data: { apiVersion: '3.0' } }));
        clients.push(run.client);

        const stderr = await refusedToStart(run);

        expect(stderr).toMatch(/cannot start/);
        expect(stderr).toContain('3.0');
        expect(stderr).toContain('1.x or 2.x');
        expect(stderr).toMatch(/Update qc-link-mcp/);
    }, 60_000);

    it.each(['1.0', '1.4', '2.0', '2.5'])(
        '[FR-12] AC-12.1 / FC-MCP-8: a QC-Link on contract %s — the server starts, names the version, and advertises every tool',
        async (version) => {
            const run = launch(await fakeQcLink(200, { success: true, data: { apiVersion: version } }));
            clients.push(run.client);
            await run.connected;

            const { tools } = await run.client.listTools();

            expect(tools).toHaveLength(TOOL_REGISTRY.length);
            expect(run.stderr()).toContain(`speaks API contract ${version}`);
        },
        60_000
    );

    it('[FR-12] AC-12.3 / FC-MCP-6: a QC-Link with no version endpoint — upgrading QC-Link is named as the remedy', async () => {
        const run = launch(await fakeQcLink(404, { message: 'Not found' }));
        clients.push(run.client);

        const stderr = await refusedToStart(run);

        expect(stderr).toMatch(/did not report an API version/);
        expect(stderr).toMatch(/Upgrade QC-Link/);
    }, 60_000);

    it('[FR-12] AC-12.4 / FC-MCP-4: an unreachable address is named, and is not reported as an authentication failure', async () => {
        const address = await closedAddress();
        const run = launch(address);
        clients.push(run.client);

        const stderr = await refusedToStart(run);

        expect(stderr).toContain(address);
        expect(stderr).toMatch(/not an authentication problem/);
    }, 60_000);
});
