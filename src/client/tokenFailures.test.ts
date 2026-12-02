import { describe, it, expect, vi, afterEach } from 'vitest';
import { classifyFailure } from './errors.js';
import { QcLinkClient, parseRetryAfter, MAX_RATE_LIMIT_RETRIES } from './QcLinkClient.js';
import { requireWritePermission } from './writeGuard.js';
import { withChecksum } from './token.js';
import type { TokenFacts } from './tokenFacts.js';

const NOW = new Date('2026-10-26T12:00:00Z');
const PAGE = 'https://web.example.com/settings?tab=pat';
const TOKEN = withChecksum(`qclp_${'deadbeef'.repeat(8)}`);

const facts = (partial: TokenFacts): TokenFacts => partial;

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('FR-5: a 401 claims only what is known', () => {
    it('[FR-5] FC-TOK-28 AC-5.1: expiry learned and past -> "expired on <date>" with the token page', () => {
        const failure = classifyFailure(401, 'Invalid or expired token', {
            facts: facts({ expiresAt: new Date('2026-10-25T12:00:00Z') }),
            now: NOW,
            tokenPage: PAGE,
        });
        expect(failure.kind).toBe('unauthenticated');
        expect(failure.message).toContain('expired on 2026-10-25');
        expect(failure.message).toContain(PAGE);
    });

    it('[FR-5] FC-TOK-29 AC-5.2: expiry in the future -> "rejected", not asserting a cause', () => {
        const failure = classifyFailure(401, 'Invalid or expired token', {
            facts: facts({ expiresAt: new Date('2026-10-29T12:00:00Z') }),
            now: NOW,
        });
        expect(failure.message).toMatch(/rejected the configured token and does not say why/);
        expect(failure.message).not.toMatch(/revoked|expired/i);
    });

    it('[FR-5] FC-TOK-30 AC-5.2: expiry unknown -> the same "rejected" message', () => {
        const unknown = classifyFailure(401, undefined, { now: NOW });
        const future = classifyFailure(401, undefined, { facts: facts({ expiresAt: new Date('2027-01-01') }), now: NOW });
        expect(unknown.message).toBe(future.message);
        expect(unknown.message).not.toMatch(/revoked|expired/i);
    });

    it('[FR-5] FC-TOK-31 AC-5.1: expiry exactly now is expired; one second ahead is rejected', () => {
        const atNow = classifyFailure(401, undefined, { facts: facts({ expiresAt: NOW }), now: NOW });
        const ahead = classifyFailure(401, undefined, {
            facts: facts({ expiresAt: new Date(NOW.getTime() + 1000) }),
            now: NOW,
        });
        expect(atNow.message).toContain('expired on');
        expect(ahead.message).toContain('rejected');
    });

    it('[FR-5] [NFR-1] FC-TOK-32 AC-5.3: no 401 message contains the token', () => {
        for (const context of [{}, { facts: facts({ expiresAt: new Date('2020-01-01') }) }]) {
            expect(classifyFailure(401, 'bad', { ...context, now: NOW }).message).not.toContain(TOKEN.slice(10, 30));
        }
    });
});

describe('FR-6: token-specific 403 and 409', () => {
    it('[FR-6] FC-TOK-35 AC-6.1: 403 TOKEN_READ_ONLY names "read" and how to get a read-write token', () => {
        const failure = classifyFailure(403, 'x', { code: 'TOKEN_READ_ONLY', tokenPage: PAGE });
        expect(failure.kind).toBe('token_read_only');
        expect(failure.message).toContain('"read"');
        expect(failure.message).toMatch(/read-write token at/);
        expect(failure.message).toContain(PAGE);
    });

    it('[FR-6] FC-TOK-36 AC-6.2: 403 TOKEN_CANNOT_MANAGE_TOKENS says tokens do not manage tokens', () => {
        const failure = classifyFailure(403, undefined, { code: 'TOKEN_CANNOT_MANAGE_TOKENS' });
        expect(failure.kind).toBe('refused');
        expect(failure.message).toMatch(/cannot create, list, rotate or revoke tokens/);
        expect(failure.message).toMatch(/web app/);
    });

    it('[FR-6] FC-TOK-37 AC-6.3: any other 403 keeps its meaning and is not a token problem', () => {
        for (const code of [undefined, 'SOMETHING_ELSE']) {
            const failure = classifyFailure(403, 'Insufficient permissions', { code });
            expect(failure.kind).toBe('refused');
            expect(failure.message).toMatch(/does not have access/);
            expect(failure.message).not.toMatch(/token's permission|read-write/);
        }
    });

    it('[FR-6] FC-TOK-38 AC-6.4: 409 WORKSPACE_MISMATCH names the learned company name', () => {
        const failure = classifyFailure(409, undefined, {
            code: 'WORKSPACE_MISMATCH',
            activeCompanyId: 'c-1',
            facts: facts({ companyName: 'Acme Ltd' }),
        });
        expect(failure.message).toContain('Acme Ltd');
        expect(failure.message).toMatch(/token for the other company/);
    });

    it('[FR-6] FC-TOK-39 AC-6.4: with no company name learned it names the activeCompanyId', () => {
        const failure = classifyFailure(409, undefined, { code: 'WORKSPACE_MISMATCH', activeCompanyId: 'c-1' });
        expect(failure.message).toContain('c-1');
    });

    it('[FR-6] FC-TOK-40 AC-6.5: another 409 keeps the existing conflict message', () => {
        const failure = classifyFailure(409, 'dup', { code: 'OTHER' });
        expect(failure.kind).toBe('conflict');
        expect(failure.message).toContain('refused this request as a conflict');
    });
});

describe('FR-4: the write guard', () => {
    it('[FR-4] FC-TOK-23 FC-TOK-26 AC-4.1 AC-4.4: a read permission is refused with a distinct kind naming "read"', () => {
        const failure = requireWritePermission(facts({ permission: 'read' }), PAGE);
        expect(failure?.kind).toBe('token_read_only');
        expect(failure?.message).toContain('"read"');
        expect(failure?.message).toContain(PAGE);
    });

    it('[FR-4] FC-TOK-24 AC-4.2: read_write is allowed', () => {
        expect(requireWritePermission(facts({ permission: 'read_write' }))).toBeUndefined();
    });

    it('[FR-4] FC-TOK-25 AC-4.3: an unknown permission is allowed - QC-Link decides', () => {
        expect(requireWritePermission(facts({}))).toBeUndefined();
    });

    it('[FR-4] FC-TOK-27 AC-4.5: the client exposes no write method and the guard makes no request', () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        requireWritePermission(facts({ permission: 'read' }));
        expect(fetchSpy).not.toHaveBeenCalled();
        for (const method of ['post', 'put', 'patch', 'delete']) {
            expect(method in QcLinkClient.prototype).toBe(false);
        }
    });
});

const sleeper = (): { sleep: (ms: number) => Promise<void>; waits: number[] } => {
    const waits: number[] = [];
    return {
        waits,
        sleep: (ms: number): Promise<void> => {
            waits.push(ms);
            return Promise.resolve();
        },
    };
};

const sequence = (...answers: Response[]): { count: () => number } => {
    let i = 0;
    vi.stubGlobal('fetch', ((): Promise<Response> => {
        const answer = answers[Math.min(i, answers.length - 1)];
        i += 1;
        return Promise.resolve(answer?.clone() ?? new Response('{}'));
    }) as unknown as typeof fetch);
    return { count: (): number => i };
};

const limited = (headers: Record<string, string> = {}, body: object = {}): Response =>
    new Response(JSON.stringify(body), { status: 429, headers });

const clientWith = (options: ConstructorParameters<typeof QcLinkClient>[2]): QcLinkClient =>
    new QcLinkClient({ apiUrl: 'http://qc.local/api/v1', token: TOKEN }, '2.5', options);

describe('FR-7: a rate-limited read waits as told, boundedly', () => {
    it('[FR-7] FC-TOK-41 AC-7.1: 429 with Retry-After 2 waits 2000 ms and returns the later success', async () => {
        const { sleep, waits } = sleeper();
        sequence(limited({ 'retry-after': '2' }), new Response('{"ok":1}', { status: 200 }));

        const result = await clientWith({ sleep }).get('/projects');

        expect(waits).toEqual([2000]);
        expect(result.ok).toBe(true);
    });

    it('[FR-7] FC-TOK-42 AC-7.2: header, else body retryAfter, else 5 seconds', async () => {
        for (const [response, expected] of [
            [limited({ 'retry-after': '3' }, { retryAfter: 9 }), 3000],
            [limited({}, { retryAfter: 9 }), 9000],
            [limited(), 5000],
        ] as const) {
            const { sleep, waits } = sleeper();
            sequence(response, new Response('{}', { status: 200 }));
            await clientWith({ sleep }).get('/projects');
            expect(waits).toEqual([expected]);
        }
    });

    it('[FR-7] FC-TOK-43 AC-7.3: always 429 -> exactly 3 requests, then rate_limited stating the wait', async () => {
        const { sleep, waits } = sleeper();
        const seen = sequence(limited({ 'retry-after': '1' }));

        const result = await clientWith({ sleep }).get('/projects');

        expect(seen.count()).toBe(1 + MAX_RATE_LIMIT_RETRIES);
        expect(waits).toEqual([1000, 1000]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.failure.kind).toBe('rate_limited');
            expect(result.failure.message).toContain('1 seconds');
        }
    });

    it('[FR-7] FC-TOK-44 AC-7.4: a 30 s wait is waited; 31 s is reported at once', async () => {
        const first = sleeper();
        sequence(limited({ 'retry-after': '30' }), new Response('{}', { status: 200 }));
        await clientWith({ sleep: first.sleep }).get('/projects');
        expect(first.waits).toEqual([30000]);

        const second = sleeper();
        const seen = sequence(limited({ 'retry-after': '31' }));
        const result = await clientWith({ sleep: second.sleep }).get('/projects');
        expect(second.waits).toEqual([]);
        expect(seen.count()).toBe(1);
        expect(!result.ok && result.failure.message).toContain('31 seconds');
    });

    it('[FR-7] FC-TOK-45 AC-7.5 AC-5.4: no other status is ever retried', async () => {
        for (const status of [400, 401, 403, 404, 409, 500, 502, 503]) {
            const { sleep, waits } = sleeper();
            const seen = sequence(new Response('{}', { status }));
            const result = await clientWith({ sleep }).get('/projects');
            expect({ status, requests: seen.count(), waits }).toEqual({ status, requests: 1, waits: [] });
            expect(result.ok).toBe(false);
        }
    });

    it('[FR-7] FC-TOK-46 AC-7.6: Retry-After as an HTTP date, garbage, negative and huge', () => {
        const now = new Date('2026-10-26T12:00:00Z');
        expect(parseRetryAfter('Mon, 26 Oct 2026 12:00:07 GMT', now)).toBe(7);
        expect(parseRetryAfter('Mon, 26 Oct 2026 11:00:00 GMT', now)).toBe(0);
        expect(parseRetryAfter('soon', now)).toBeUndefined();
        expect(parseRetryAfter('-5', now)).toBeUndefined();
        expect(parseRetryAfter('', now)).toBeUndefined();
        expect(parseRetryAfter(null, now)).toBeUndefined();
        expect(parseRetryAfter('99999999', now)).toBe(99999999);
    });
});

describe('FR-5, FR-6 through the client: codes and learned facts reach the message', () => {
    it('[FR-5] AC-5.1 AC-5.4: a 401 after a learned expiry has passed says expired, once', async () => {
        const seen = sequence(new Response(JSON.stringify({ success: false, message: 'Invalid or expired token' }), { status: 401 }));
        const client = clientWith({
            facts: facts({ expiresAt: new Date('2026-10-25T00:00:00Z') }),
            now: () => NOW,
            tokenPage: PAGE,
        });

        const result = await client.get('/projects');

        expect(seen.count()).toBe(1);
        expect(!result.ok && result.failure.message).toContain('expired on 2026-10-25');
    });

    it('[FR-6] AC-6.1 AC-6.4: the body code and activeCompanyId are read from the error body', async () => {
        sequence(new Response(JSON.stringify({ code: 'TOKEN_READ_ONLY' }), { status: 403 }));
        const readOnly = await clientWith({}).get('/projects');
        expect(!readOnly.ok && readOnly.failure.kind).toBe('token_read_only');

        sequence(new Response(JSON.stringify({ code: 'WORKSPACE_MISMATCH', activeCompanyId: 'c-9' }), { status: 409 }));
        const mismatch = await clientWith({}).get('/projects');
        expect(!mismatch.ok && mismatch.failure.message).toContain('c-9');
    });
});
