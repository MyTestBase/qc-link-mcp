import { describe, it, expect, vi, afterEach } from 'vitest';
import { discover, resolveAddress, tokenPageFor, webOriginFor, type DiscoveryOutcome } from './discovery.js';
import { GENERIC_TOKEN_PAGE } from './token.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

const stub = (impl: (input: string | URL, init?: RequestInit) => Promise<Response>): void => {
    vi.stubGlobal('fetch', impl as unknown as typeof fetch);
};

const described = (info: Record<string, string>): DiscoveryOutcome => ({ described: true, info });

describe('FR-8: discovery', () => {
    it('[FR-8] AC-8.8 FC-TOK-21: sends no Authorization header and does not follow redirects', async () => {
        let init: RequestInit | undefined;
        let url = '';
        stub(async (input, options) => {
            url = String(input);
            init = options;
            return new Response(JSON.stringify({ name: 'QC-Link', apiUrl: 'https://qc.example.com/api/v1' }));
        });

        const outcome = await discover('https://qc.example.com');

        expect(url).toBe('https://qc.example.com/.well-known/qc-link.json');
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
        expect(init?.redirect).toBe('manual');
        expect(outcome.described).toBe(true);
    });

    it('[FR-8] AC-8.7 FC-TOK-20: a 404, malformed JSON, an empty object or an unreachable host is not fatal', async () => {
        const answers: Array<() => Promise<Response>> = [
            (): Promise<Response> => Promise.resolve(new Response('', { status: 404 })),
            (): Promise<Response> => Promise.resolve(new Response('<html>', { status: 200 })),
            (): Promise<Response> => Promise.resolve(new Response('{}', { status: 200 })),
            (): Promise<Response> => Promise.resolve(new Response('7', { status: 200 })),
            (): Promise<Response> => Promise.reject(new Error('connect ECONNREFUSED')),
            (): Promise<Response> => Promise.resolve(new Response('', { status: 302 })),
        ];
        for (const answer of answers) {
            stub(answer);
            const outcome = await discover('https://qc.example.com');
            expect(outcome.described).toBe(false);
            if (!outcome.described) expect(outcome.note).toMatch(/did not describe itself/);
        }
    });

    it('[FR-8] NFR-2: a host that never answers times out and is reported', async () => {
        stub((_input, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }));

        const outcome = await discover('https://qc.example.com', 20);

        expect(outcome.described).toBe(false);
        if (!outcome.described) expect(outcome.note).toContain('timed out');
    });
});

describe('FR-8: the origin never moves', () => {
    it('[FR-8] AC-8.2 FC-TOK-14: with only QC_LINK_URL, the discovered path is joined to the configured origin', () => {
        const result = resolveAddress(
            { qcLinkUrl: 'https://api.example.com' },
            described({ apiUrl: 'https://api.example.com/api/v1/' })
        );
        expect(result.apiUrl).toBe('https://api.example.com/api/v1');
        expect(result.notes).toEqual([]);
    });

    it('[FR-8] AC-8.2: with only QC_LINK_URL and no usable discovery it assumes /api/v1 and says so', () => {
        const result = resolveAddress({ qcLinkUrl: 'https://api.example.com' }, { described: false, note: 'n' });
        expect(result.apiUrl).toBe('https://api.example.com/api/v1');
        expect(result.notes.join(' ')).toMatch(/assuming \/api\/v1/);
    });

    it('[FR-8] AC-8.3 FC-TOK-15: QC_LINK_API_URL wins for requests when both are set', () => {
        const result = resolveAddress(
            { apiUrl: 'https://a.example.com/api/v1', qcLinkUrl: 'https://b.example.com' },
            described({ apiUrl: 'https://b.example.com/other' })
        );
        expect(result.apiUrl).toBe('https://a.example.com/api/v1');
    });

    it('[FR-8] AC-8.5 FC-TOK-17: an advertised API on another origin warns and is not used', () => {
        const result = resolveAddress(
            { apiUrl: 'https://qc.example.com/api/v1' },
            described({ apiUrl: 'https://other.example.com/api/v1' })
        );
        expect(result.apiUrl).toBe('https://qc.example.com/api/v1');
        expect(result.notes.join(' ')).toMatch(/warning.*other\.example\.com/);
        expect(result.notes.join(' ')).not.toContain('#610');
    });

    it('[FR-8] AC-8.5 FC-TOK-18: an advertised localhost on a real domain names qc-link-backend#610', () => {
        const result = resolveAddress(
            { qcLinkUrl: 'https://api.example.com' },
            described({ apiUrl: 'http://localhost:3000/api/v1' })
        );
        expect(result.apiUrl).toBe('https://api.example.com/api/v1');
        expect(result.notes.join(' ')).toContain('qc-link-backend#610');
    });

    it('[FR-8] AC-8.5: a local configured host advertising localhost is not a warning on the same origin', () => {
        const result = resolveAddress(
            { apiUrl: 'http://localhost:3000/api/v1' },
            described({ apiUrl: 'http://localhost:3000/api/v1' })
        );
        expect(result.notes).toEqual([]);
    });

    it('[FR-8] AC-8.8 FC-TOK-22: a hostile well-known never becomes the destination', () => {
        for (const hostile of ['https://evil.example/api/v1', 'http://169.254.169.254/latest', 'javascript:alert(1)']) {
            const result = resolveAddress({ qcLinkUrl: 'https://api.example.com' }, described({ apiUrl: hostile }));
            expect(new URL(result.apiUrl).origin).toBe('https://api.example.com');
        }
    });
});

describe('FR-8: the token-creation page', () => {
    it('[FR-8] AC-8.6 FC-TOK-19: a discovered link is used when it is not a local address', () => {
        expect(tokenPageFor({ tokenCreationUrl: 'https://web.example.com/settings?tab=pat' }, 'https://api.example.com/api/v1')).toBe(
            'https://web.example.com/settings?tab=pat'
        );
    });

    it('[FR-8] AC-8.6 FC-TOK-19: a local link while the configured host is real is replaced by generic wording', () => {
        expect(tokenPageFor({ tokenCreationUrl: 'http://localhost:5173/settings?tab=pat' }, 'https://api.example.com/api/v1')).toBe(
            GENERIC_TOKEN_PAGE
        );
    });

    it('[FR-8] a local link is fine when the configured host is local too; no link means generic wording', () => {
        expect(tokenPageFor({ tokenCreationUrl: 'http://localhost:5173/settings?tab=pat' }, 'http://localhost:3000/api/v1')).toContain(
            'localhost:5173'
        );
        expect(tokenPageFor(undefined, 'https://api.example.com/api/v1')).toBe(GENERIC_TOKEN_PAGE);
        expect(tokenPageFor({ tokenCreationUrl: 'not a url' }, 'https://api.example.com/api/v1')).toBe(GENERIC_TOKEN_PAGE);
    });
});

describe('webOriginFor (feature 151 FR-1 AC-1.4)', () => {
    it('gives the advertised web origin, a path ignored', () => {
        expect(webOriginFor({ webUrl: 'https://qc.example.com/app/' }, 'https://api.example.com/api/v1')).toBe('https://qc.example.com');
    });
    it('gives nothing when none is advertised or it is not http(s)', () => {
        expect(webOriginFor(undefined, 'https://api.example.com/api/v1')).toBeUndefined();
        expect(webOriginFor({ webUrl: 'ftp://qc.example.com' }, 'https://api.example.com/api/v1')).toBeUndefined();
    });
    it('drops a local address when the QC-Link reached is not local (#610), and keeps it when it is local', () => {
        expect(webOriginFor({ webUrl: 'http://localhost:5173' }, 'https://api.example.com/api/v1')).toBeUndefined();
        expect(webOriginFor({ webUrl: 'http://localhost:5173' }, 'http://localhost:3000/api/v1')).toBe('http://localhost:5173');
    });
});

describe('webOriginFor, the fourth cell (functional case FC-SHARE-9)', () => {
    it('keeps a non-local web address when the API reached is local', () => {
        expect(webOriginFor({ webUrl: 'https://qc.example.com' }, 'http://localhost:3000/api/v1')).toBe('https://qc.example.com');
    });
});
