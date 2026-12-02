import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkContractVersion, CONTRACT_FEATURES, supportsFeature } from './version.js';

const API_URL = 'http://qc.local:3000/api/v1';

const versionBody = (apiVersion: unknown): Response =>
    new Response(JSON.stringify({ success: true, data: { apiVersion } }), { status: 200 });

const stubFetch = (impl: () => Promise<Response>): void => {
    vi.stubGlobal('fetch', impl as unknown as typeof fetch);
};

afterEach((): void => {
    vi.unstubAllGlobals();
});

describe('FR-9: contract 2.5 and token introspection (feature 124)', () => {
    it('[FR-9] AC-9.1 FC-TOK-57: contracts 1.0, 1.4, 2.0 and 2.5 are accepted; 3.0 is refused', async () => {
        for (const version of ['1.0', '1.4', '2.0', '2.5']) {
            stubFetch(async () => versionBody(version));
            const outcome = await checkContractVersion(API_URL);
            expect({ version, compatible: outcome.compatible }).toEqual({ version, compatible: true });
            expect(outcome.message).toContain(`speaks API contract ${version}`);
        }
        stubFetch(async () => versionBody('3.0'));
        expect((await checkContractVersion(API_URL)).compatible).toBe(false);
    });

    it('[FR-9] AC-9.2: introspection is supported from 2.5 only; never on 1.x, 2.0-2.4 or an unknown version', () => {
        expect(CONTRACT_FEATURES.tokenIntrospection).toBe('2.5');
        for (const version of ['1.0', '1.4', '1.9', '2.0', '2.4', undefined, 'banana', '3.0']) {
            expect(supportsFeature(version, 'tokenIntrospection')).toBe(false);
        }
        for (const version of ['2.5', '2.6', '2.10']) {
            expect(supportsFeature(version, 'tokenIntrospection')).toBe(true);
        }
    });

    it('[FR-9] AC-2.4: the startup message does not list introspection as a missing tool filter', async () => {
        stubFetch(async () => versionBody('2.0'));
        expect((await checkContractVersion(API_URL)).message).not.toMatch(/permission and expiry|token\'s permission/);
    });

    it('[FR-8] AC-8.8 NFR-2: the handshake sends no Authorization header, does not follow redirects and has a timeout', async () => {
        let init: RequestInit | undefined;
        vi.stubGlobal('fetch', (async (_input: string | URL, options?: RequestInit) => {
            init = options;
            return versionBody('2.5');
        }) as unknown as typeof fetch);

        await checkContractVersion(API_URL);

        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
        expect(init?.redirect).toBe('manual');
        expect(init?.signal).toBeInstanceOf(AbortSignal);
    });
});
