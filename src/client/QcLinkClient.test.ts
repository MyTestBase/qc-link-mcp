import { describe, it, expect, vi, afterEach } from 'vitest';
import { QcLinkClient } from './QcLinkClient.js';

const client = new QcLinkClient({ apiUrl: 'http://qc.local/api/v1', token: 'qclp_secret' });

const mockFetch = (impl: typeof fetch): void => vi.stubGlobal('fetch', impl);
afterEach((): void => {
    vi.unstubAllGlobals();
});

describe('FR-11, FR-2: the client refuses to leave the configured QC-Link', () => {
    it('[FR-11] FC-MCP-57: an absolute URL is refused before any request is made', async () => {
        let called = false;
        mockFetch((async () => { called = true; return new Response('{}'); }) as typeof fetch);

        const result = await client.get('https://evil.example.com/steal');

        expect(result.ok).toBe(false);
        // The point: the user's QC-Link token is never sent anywhere else.
        expect(called).toBe(false);
    });

    it('[FR-11] FC-MCP-57: a protocol-relative URL is refused too', async () => {
        let called = false;
        mockFetch((async () => { called = true; return new Response('{}'); }) as typeof fetch);

        const result = await client.get('//evil.example.com/steal');

        expect(result.ok).toBe(false);
        expect(called).toBe(false);
    });

    it('[FR-11] FC-MCP-57: traversal out of the API root is refused', async () => {
        let called = false;
        mockFetch((async () => { called = true; return new Response('{}'); }) as typeof fetch);

        const result = await client.get('../../../admin');

        expect(result.ok).toBe(false);
        expect(called).toBe(false);
    });

    it('[FR-2] a normal path is resolved under the API root', async () => {
        let seen = '';
        mockFetch((async (input: string | URL) => {
            seen = String(input);
            return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }) as unknown as typeof fetch);

        await client.get('/projects');

        expect(seen).toBe('http://qc.local/api/v1/projects');
    });

    it('[FR-2] NFR-1: the token is sent as a bearer credential and appears nowhere else', async () => {
        let headers: Headers | undefined;
        mockFetch((async (_input: string | URL, init?: RequestInit) => {
            headers = new Headers(init?.headers);
            return new Response(JSON.stringify({}), { status: 200 });
        }) as unknown as typeof fetch);

        await client.get('/projects');

        expect(headers?.get('authorization')).toBe('Bearer qclp_secret');
    });

    it('[FR-2] FC-MCP-41: a 403 becomes a refusal, and carries no data field to mistake for empty', async () => {
        mockFetch((async () => new Response(JSON.stringify({ message: 'nope' }), { status: 403 })) as typeof fetch);

        const result = await client.get<string[]>('/projects');

        expect(result.ok).toBe(false);
        expect('data' in result).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('refused');
    });

    it('[FR-2] FC-MCP-46: an empty collection is a success, not a failure', async () => {
        mockFetch((async () => new Response(JSON.stringify([]), { status: 200 })) as typeof fetch);

        const result = await client.get<string[]>('/projects');

        expect(result.ok).toBe(true);
        if (result.ok) expect(result.data).toEqual([]);
    });

    it('[FR-2] AC-12.4: an unreachable QC-Link names the address and is not an auth failure', async () => {
        mockFetch((async () => { throw new Error('ECONNREFUSED'); }) as typeof fetch);

        const result = await client.get('/projects');

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.failure.kind).toBe('unavailable');
            expect(result.failure.message).toContain('http://qc.local/api/v1');
        }
    });

    it('[FR-2] a non-JSON body on a failure does not crash the classification', async () => {
        mockFetch((async () => new Response('<html>gateway timeout</html>', { status: 504 })) as typeof fetch);

        const result = await client.get('/projects');

        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('server_error');
    });

    it('[FR-2] FR-11: a redirect is classified, never followed with the token (contract 2.0, backend #533)', async () => {
        // A refused GitHub App install callback answers 302 to the web app since contract 2.0, and
        // `qc_link_read` can reach that path. Following it would carry the bearer token along.
        let init: RequestInit | undefined;
        mockFetch((async (_input: string | URL, requestInit?: RequestInit) => {
            init = requestInit;
            return new Response(null, { status: 302, headers: { location: 'http://app.local/settings?error=install_refused' } });
        }) as unknown as typeof fetch);

        const result = await client.get('/integrations/github/app/callback');

        expect(init?.redirect).toBe('manual');
        expect(result.ok).toBe(false);
        expect('data' in result).toBe(false);
        if (!result.ok) {
            expect(result.failure.kind).toBe('redirected');
            expect(result.failure.status).toBe(302);
            expect(result.failure.message).not.toContain('qclp_secret');
        }
    });

    it('[FR-2] a 400 is reported from its message alone — VALIDATION_ERROR entries are not read (contract 2.0, backend #555)', async () => {
        // Contract 2.0 dropped `value` from each `errors[]` entry. This client never read `errors[]`,
        // so a 400 reads the same on 1.x and 2.x: QC-Link's `message`, nothing from the entries.
        const body = (withValue: boolean): string =>
            JSON.stringify({
                success: false,
                message: 'Validation failed',
                errors: [{ type: 'field', path: 'limit', location: 'query', msg: 'Invalid value', ...(withValue ? { value: 'abc' } : {}) }],
            });
        const messages: string[] = [];
        for (const withValue of [true, false]) {
            mockFetch((async () => new Response(body(withValue), { status: 400 })) as typeof fetch);

            const result = await client.get('/projects', { limit: 'abc' });

            expect(result.ok).toBe(false);
            if (!result.ok) {
                expect(result.failure.status).toBe(400);
                expect(result.failure.message).toContain('Validation failed');
                expect(result.failure.message).not.toContain('abc');
                messages.push(result.failure.message);
            }
        }
        expect(messages[0]).toBe(messages[1]);
    });

    it('[FR-2] undefined query values are dropped, not sent as the string "undefined"', async () => {
        let seen = '';
        mockFetch((async (input: string | URL) => {
            seen = String(input);
            return new Response(JSON.stringify({}), { status: 200 });
        }) as unknown as typeof fetch);

        await client.get('/projects', { page: 1, search: undefined });

        expect(seen).toContain('page=1');
        expect(seen).not.toContain('undefined');
    });
});
