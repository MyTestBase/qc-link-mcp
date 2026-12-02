import { describe, it, expect, vi, afterEach } from 'vitest';
import { QcLinkClient } from './QcLinkClient.js';
import { introspect } from './introspection.js';
import { buildReport } from '../report.js';
import { checkTokenShape, withChecksum } from './token.js';
import { loadConfig } from '../config.js';

/**
 * NFR-1 - the token is never shown. Every new failure and report path is run with a token made of a
 * recognisable pattern, and no output may contain any run of 4+ of its characters after the prefix.
 */
const TOKEN = withChecksum(`qclp_${'cafef00d'.repeat(8)}`);
const SECRET = TOKEN.slice(5);

const leaks = (text: string): boolean => {
    for (let i = 0; i + 4 <= SECRET.length; i++) {
        if (text.includes(SECRET.slice(i, i + 4))) return true;
    }
    return false;
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('NFR-1: no output contains the token', () => {
    it('[NFR-1] FC-TOK-69: every failure status, with a body that echoes nothing, yields a token-free message', async () => {
        const client = new QcLinkClient({ apiUrl: 'http://qc.local/api/v1', token: TOKEN }, '2.5', {
            sleep: (): Promise<void> => Promise.resolve(),
        });
        const bodies: Array<[number, object]> = [
            [401, { message: 'Invalid or expired token' }],
            [403, { code: 'TOKEN_READ_ONLY' }],
            [403, { code: 'TOKEN_CANNOT_MANAGE_TOKENS' }],
            [403, { message: 'Insufficient permissions' }],
            [409, { code: 'WORKSPACE_MISMATCH', activeCompanyId: 'c-1' }],
            [429, { retryAfter: 1 }],
            [500, { message: 'boom' }],
        ];
        for (const [status, body] of bodies) {
            vi.stubGlobal('fetch', (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch);
            const result = await client.get('/projects');
            expect(result.ok).toBe(false);
            if (!result.ok) expect(leaks(result.failure.message)).toBe(false);
        }
        vi.stubGlobal('fetch', (async () => {
            throw new Error('connect ECONNREFUSED');
        }) as unknown as typeof fetch);
        const unreachable = await client.get('/projects');
        expect(!unreachable.ok && leaks(unreachable.failure.message)).toBe(false);
    });

    it('[NFR-1] FC-TOK-69: the introspection outcomes carry no token', async () => {
        for (const impl of [
            async (): Promise<Response> => new Response('', { status: 401 }),
            async (): Promise<Response> => new Response('', { status: 500 }),
            async (): Promise<Response> => {
                throw new Error('connect ECONNREFUSED');
            },
        ]) {
            vi.stubGlobal('fetch', impl as unknown as typeof fetch);
            const outcome = await introspect('http://qc.local/api/v1', TOKEN, 'the page');
            expect(leaks(JSON.stringify(outcome))).toBe(false);
        }
    });

    it('[NFR-1] FC-TOK-69: the report, which is never given the token, carries none', () => {
        const text = JSON.stringify(
            buildReport({
                source: 'introspected',
                facts: { permission: 'read', expiresAt: new Date(Date.now() + 3600_000), ownerName: 'Quinn Ayres' },
                address: 'http://qc.local/api/v1',
                legacyShape: true,
                tokenPage: 'the page',
                now: new Date(),
            })
        );
        expect(leaks(text)).toBe(false);
    });

    it('[NFR-1] FC-TOK-10: every shape refusal and configuration error is token-free', () => {
        const variants = [
            TOKEN.slice(0, -8),
            `${TOKEN.slice(0, 30)} ${TOKEN.slice(30)}`,
            `${TOKEN.slice(0, 20)}g${TOKEN.slice(21)}`,
            `${TOKEN.slice(0, -1)}${TOKEN.endsWith('0') ? '1' : '0'}`,
        ];
        for (const variant of variants) {
            const checked = checkTokenShape(variant);
            expect(checked.ok).toBe(false);
            if (!checked.ok) expect(leaks(checked.message)).toBe(false);
            try {
                loadConfig({ QC_LINK_API_URL: 'http://qc.local/api/v1', QC_LINK_TOKEN: variant });
            } catch (error) {
                expect(leaks(String(error))).toBe(false);
            }
        }
    });
});
