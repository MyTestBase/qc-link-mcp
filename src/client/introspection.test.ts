import { describe, it, expect, vi, afterEach } from 'vitest';
import { introspect, introspectionUrlFor, parseTokenFacts } from './introspection.js';
import { withChecksum } from './token.js';

const TOKEN = withChecksum(`qclp_${'deadbeef'.repeat(8)}`);
const PAGE = 'https://web.example.com/settings?tab=pat';
const API = 'https://api.example.com/api/v1';

afterEach(() => {
    vi.unstubAllGlobals();
});

const stub = (impl: (input: string | URL, init?: RequestInit) => Promise<Response>): void => {
    vi.stubGlobal('fetch', impl as unknown as typeof fetch);
};

// The flat payload of GET /users/me/tokens/current on backend main (spec section 8).
const payload = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    success: true,
    data: {
        tokenId: 't-1',
        name: 'MCP laptop',
        permission: 'read_write',
        companyId: 'c-1',
        companyName: 'Acme Ltd',
        expiresAt: '2026-11-25T00:00:00.000Z',
        createdAt: '2026-10-26T00:00:00.000Z',
        isLegacy: false,
        status: 'active',
        owner: { id: 'u-1', email: 'qa@example.com', firstName: 'Quinn', lastName: 'Ayres', role: 'qa_engineer' },
        ...overrides,
    },
});

describe('FR-2: parsing the introspection payload', () => {
    it('[FR-2] AC-2.1 FC-TOK-47: records permission, expiry, status, legacy flag, company and owner', () => {
        const facts = parseTokenFacts(payload());
        expect(facts?.permission).toBe('read_write');
        expect(facts?.expiresAt?.toISOString()).toBe('2026-11-25T00:00:00.000Z');
        expect(facts?.createdAt?.toISOString()).toBe('2026-10-26T00:00:00.000Z');
        expect(facts?.status).toBe('active');
        expect(facts?.isLegacy).toBe(false);
        expect(facts?.companyName).toBe('Acme Ltd');
        expect(facts?.ownerName).toBe('Quinn Ayres');
        expect(facts?.ownerRole).toBe('qa_engineer');
        expect(facts?.tokenName).toBe('MCP laptop');
    });

    it('[FR-2] TD-10: the owner email is not retained anywhere in the facts', () => {
        expect(JSON.stringify(parseTokenFacts(payload()))).not.toContain('qa@example.com');
    });

    it('[FR-2] an older server without createdAt is tolerated, and so is an unwrapped body', () => {
        expect(parseTokenFacts(payload({ createdAt: undefined }))?.createdAt).toBeUndefined();
        const data = (payload().data ?? {}) as Record<string, unknown>;
        expect(parseTokenFacts(data)?.permission).toBe('read_write');
    });

    it('[FR-2] AC-2.5 FC-TOK-51: nothing usable, or not an object, is undefined', () => {
        for (const body of [null, 'x', 7, {}, { data: {} }, { data: { permission: 'admin', expiresAt: 'soon' } }]) {
            expect(parseTokenFacts(body)).toBeUndefined();
        }
    });

    it('[FR-2] an unparseable date or unknown permission becomes unknown, not a guess', () => {
        const facts = parseTokenFacts(payload({ expiresAt: 'tomorrow-ish', permission: 'read' }));
        expect(facts?.expiresAt).toBeUndefined();
        expect(facts?.permission).toBe('read');
    });
});

describe('FR-2 / TD-7: the introspection call', () => {
    it('[FR-2] AC-2.1 FC-TOK-47: one authenticated GET to the configured origin, redirects not followed', async () => {
        const seen: Array<{ url: string; init?: RequestInit }> = [];
        stub(async (input, init) => {
            seen.push({ url: String(input), ...(init ? { init } : {}) });
            return new Response(JSON.stringify(payload()), { status: 200 });
        });

        const outcome = await introspect(API, TOKEN, PAGE);

        expect(outcome.kind).toBe('known');
        expect(seen).toHaveLength(1);
        expect(seen[0]?.url).toBe(introspectionUrlFor(API));
        expect(seen[0]?.url).toBe('https://api.example.com/api/v1/users/me/tokens/current');
        expect(new Headers(seen[0]?.init?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
        expect(seen[0]?.init?.redirect).toBe('manual');
    });

    it('[FR-2] AC-2.6 FC-TOK-52: a 401 is rejected with the FR-5 message and no claim of cause', async () => {
        stub(async () => new Response(JSON.stringify({ success: false, message: 'Invalid or expired token' }), { status: 401 }));

        const outcome = await introspect(API, TOKEN, PAGE);

        expect(outcome.kind).toBe('rejected');
        if (outcome.kind === 'rejected') {
            expect(outcome.message).toMatch(/rejected the configured token/);
            expect(outcome.message).not.toMatch(/revoked|expired/i);
            expect(outcome.message).toContain(PAGE);
            expect(outcome.message).not.toContain(TOKEN.slice(10, 30));
        }
    });

    it('[FR-2] AC-2.5 FC-TOK-51: a 500, a 404 or a malformed body is unverified, not fatal', async () => {
        for (const response of [
            new Response('', { status: 500 }),
            new Response('', { status: 404 }),
            new Response('<html>', { status: 200 }),
            new Response('{}', { status: 200 }),
        ]) {
            stub(async () => response.clone());
            const outcome = await introspect(API, TOKEN, PAGE);
            expect(outcome.kind).toBe('unverified');
        }
    });

    it('[FR-2] a connection failure refuses to start with a connection message, not an auth one', async () => {
        stub(async () => {
            throw new Error('connect ECONNREFUSED');
        });

        const outcome = await introspect(API, TOKEN, PAGE);

        expect(outcome.kind).toBe('unreachable');
        if (outcome.kind === 'unreachable') expect(outcome.message).toMatch(/not an authentication problem/);
    });

    it('[NFR-2] FC-TOK-70: a QC-Link that never answers times out and the outcome is stated', async () => {
        stub(
            (_input, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
                })
        );

        const outcome = await introspect(API, TOKEN, PAGE, 20);

        expect(outcome.kind).toBe('unreachable');
        if (outcome.kind === 'unreachable') expect(outcome.message).toMatch(/no answer within/);
    });
});
