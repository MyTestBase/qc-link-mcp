import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    checkContractVersion,
    CONTRACT_FEATURES,
    describeFeature,
    isSupportedContract,
    missingFeatures,
    NEWEST_USED_CONTRACT,
    parseContractVersion,
    SUPPORTED_MAJORS,
    SUPPORTED_RANGE,
    supportsFeature,
    versionUrlFor,
} from './version.js';
import { withChecksum } from './token.js';
import { QcLinkClient } from './QcLinkClient.js';
import { start } from '../server.js';

/**
 * FR-12 — the startup version handshake.
 *
 * `fetch` is stubbed: these tests pin how each answer QC-Link can give is classified. That the real
 * QC-Link answers `/api/version` at all is the integration suite's job.
 */
const API_URL = 'http://qc.local:3000/api/v1';

const versionBody = (apiVersion: unknown): Response =>
    new Response(JSON.stringify({ success: true, data: { apiVersion } }), { status: 200 });

const stubFetch = (impl: (url: string) => Promise<Response>): string[] => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', (async (input: string | URL) => {
        seen.push(String(input));
        return impl(String(input));
    }) as unknown as typeof fetch);
    return seen;
};

afterEach((): void => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('FR-12: the startup version handshake', () => {
    it('[FR-12] the version is asked for at the origin\'s /api/version, outside the versioned prefix', () => {
        // Asking `/api/v1/version` authenticates first and answers 401 — version skew would then be
        // indistinguishable from a bad token, the confusion the endpoint exists to prevent.
        expect(versionUrlFor(API_URL)).toBe('http://qc.local:3000/api/version');
        expect(versionUrlFor('https://qc.example.com/api/v1')).toBe('https://qc.example.com/api/version');
    });

    it('[FR-12] AC-12.1: a QC-Link on the supported contract is compatible, and the request carries no token', async () => {
        let headers: Headers | undefined;
        vi.stubGlobal('fetch', (async (_input: string | URL, init?: RequestInit) => {
            headers = new Headers(init?.headers);
            return versionBody('1.0');
        }) as unknown as typeof fetch);

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(true);
        expect(outcome.serverVersion).toBe('1.0');
        // Unauthenticated by design (backend TD-5): it must work before a credential does.
        expect(headers?.get('authorization')).toBeNull();
    });

    it('[FR-12] FC-MCP-8: the supported range is contract 1.x and 2.x — a decision, asserted so it stays one', () => {
        expect(SUPPORTED_MAJORS).toEqual([1, 2]);
        expect(SUPPORTED_RANGE).toBe('1.x or 2.x');
    });

    it.each(['1.0', '1.3', '1.7', '2.0', '2.4'])(
        '[FR-12] AC-12.1 / FC-MCP-8: contract %s is compatible, and the startup message names it',
        async (version) => {
            // 1.x keeps an older QC-Link working; 2.x is QC-Link after backend #286. Minor versions are
            // additive by the contract's own rule, so any minor on a supported major is readable.
            stubFetch(async () => versionBody(version));

            const outcome = await checkContractVersion(API_URL);

            expect(outcome.compatible).toBe(true);
            expect(outcome.serverVersion).toBe(version);
            expect(outcome.message).toContain(`speaks API contract ${version}`);
            expect(outcome.message).toContain(API_URL);
        }
    );

    it.each(['3.0', '0.9'])(
        '[FR-12] AC-12.2 / FC-MCP-5, 8: contract %s is outside the range — both versions and the action are named',
        async (version) => {
            stubFetch(async () => versionBody(version));

            const outcome = await checkContractVersion(API_URL);

            expect(outcome.compatible).toBe(false);
            expect(outcome.serverVersion).toBe(version);
            expect(outcome.message).toContain(version);
            expect(outcome.message).toContain(SUPPORTED_RANGE);
            expect(outcome.message).toMatch(/Update qc-link-mcp/);
        }
    );

    it('[FR-12] FC-MCP-8: a version that is not <major>.<minor> is not compatible, whatever its first digit', () => {
        expect(parseContractVersion('2.0')).toEqual({ major: 2, minor: 0 });
        expect(parseContractVersion('1.10')).toEqual({ major: 1, minor: 10 });
        expect(parseContractVersion('2.1.3')).toEqual({ major: 2, minor: 1 });
        for (const malformed of ['2', '2.x', 'v2.0', '1.0-beta', 'banana', '']) {
            expect(parseContractVersion(malformed)).toBeUndefined();
            expect(isSupportedContract(malformed)).toBe(false);
        }
        expect(isSupportedContract('1.0')).toBe(true);
        expect(isSupportedContract('2.0')).toBe(true);
        expect(isSupportedContract('3.0')).toBe(false);
    });

    it('[FR-12] AC-12.3 / FC-MCP-6: a QC-Link with no version endpoint names upgrading QC-Link as the remedy', async () => {
        stubFetch(async () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404 }));

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(false);
        expect(outcome.message).toMatch(/did not report an API version/);
        expect(outcome.message).toMatch(/Upgrade QC-Link/);
    });

    it('[FR-12] AC-12.3 / FC-MCP-6: an answer that carries no version cannot establish compatibility', async () => {
        for (const body of [versionBody(undefined), versionBody(1), new Response('<html>ok</html>', { status: 200 })]) {
            stubFetch(async () => body);

            const outcome = await checkContractVersion(API_URL);

            expect(outcome.compatible).toBe(false);
            expect(outcome.message).toMatch(/cannot establish compatibility/);
        }
    });

    it('[FR-12] AC-12.4 / FC-MCP-4: an unreachable QC-Link names the configured address and is not an auth failure', async () => {
        stubFetch(async () => {
            throw new Error('connect ECONNREFUSED 127.0.0.1:3000');
        });

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(false);
        expect(outcome.message).toContain(API_URL);
        expect(outcome.message).toMatch(/not an authentication problem/);
        expect(outcome.message).not.toMatch(/token/i);
    });

    it('[FR-12] AC-12.2 / FC-MCP-5: against an incompatible QC-Link (3.0) the server does not start, so advertises no tools', async () => {
        vi.stubEnv('QC_LINK_API_URL', API_URL);
        vi.stubEnv('QC_LINK_TOKEN', withChecksum(`qclp_${'ab'.repeat(32)}`));
        const seen = stubFetch(async () => versionBody('3.0'));
        const stderr: string[] = [];
        vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string) => {
            stderr.push(String(chunk));
            return true;
        }) as typeof process.stderr.write);

        const result = await start();

        expect(result.started).toBe(false);
        expect(result.reason).toContain('3.0');
        expect(result.reason).toContain(SUPPORTED_RANGE);
        expect(stderr.join('')).toMatch(/cannot start/);
        // Only discovery (unauthenticated, best effort) and the handshake were attempted — no tool was
        // ever reachable to make a data request.
        expect(seen).toEqual(['http://qc.local:3000/.well-known/qc-link.json', 'http://qc.local:3000/api/version']);
    });
});

describe('FR-12: optional filters follow the contract minor QC-Link reports', () => {
    // Every supported major is compatible, but an older 1.x minor silently IGNORES a filter it predates — the
    // requirement `search` (1.1, backend #496) and the issue `statusCategory` (1.2, backend #495).
    // A tool sending one to an older QC-Link would present an unfiltered list as the answer.
    it('[FR-12] FR-4, FR-7: each filter is honoured from the minor that introduced it, and on every later supported major', () => {
        expect(CONTRACT_FEATURES.requirementSearch).toBe('1.1');
        expect(CONTRACT_FEATURES.issueStatusCategory).toBe('1.2');

        expect(supportsFeature('1.0', 'requirementSearch')).toBe(false);
        expect(supportsFeature('1.1', 'requirementSearch')).toBe(true);
        expect(supportsFeature('1.1', 'issueStatusCategory')).toBe(false);
        expect(supportsFeature('1.2', 'issueStatusCategory')).toBe(true);
        expect(supportsFeature('1.3', 'issueStatusCategory')).toBe(true);
        // Minor compared numerically, not as text: 1.10 is newer than 1.2.
        expect(supportsFeature('1.10', 'issueStatusCategory')).toBe(true);
        // Contract 2.0 (backend #286) removed nothing these filters use: every 2.x has both.
        expect(supportsFeature('2.0', 'requirementSearch')).toBe(true);
        expect(supportsFeature('2.0', 'issueStatusCategory')).toBe(true);
        expect(supportsFeature('2.5', 'requirementSearch')).toBe(true);
        // A major this client refuses to start against supports nothing — it is never asked.
        expect(supportsFeature('3.0', 'requirementSearch')).toBe(false);
        expect(supportsFeature('0.9', 'requirementSearch')).toBe(false);
    });

    it('[FR-12] an unknown or unparseable version supports nothing optional', () => {
        expect(supportsFeature(undefined, 'requirementSearch')).toBe(false);
        expect(supportsFeature('banana', 'requirementSearch')).toBe(false);
    });

    it('[FR-12] the client answers supports() from the version it was given at the handshake', () => {
        const config = { apiUrl: 'http://qc.local/api/v1', token: 't' };
        expect(new QcLinkClient(config).supports('requirementSearch')).toBe(false);
        expect(new QcLinkClient(config, '1.1').supports('requirementSearch')).toBe(true);
        expect(new QcLinkClient(config, '1.1').supports('issueStatusCategory')).toBe(false);
        expect(new QcLinkClient(config, '1.3').supports('issueStatusCategory')).toBe(true);
        expect(new QcLinkClient(config, '2.0').supports('requirementSearch')).toBe(true);
        expect(new QcLinkClient(config, '2.0').supports('issueStatusCategory')).toBe(true);
    });

    it('[FR-12] AC-12.1: a compatible but older QC-Link starts, and the startup message names what it cannot do', async () => {
        stubFetch(async () => versionBody('1.0'));

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(true);
        expect(missingFeatures('1.0')).toEqual([
            'requirementSearch',
            'issueStatusCategory',
            'tokenIntrospection',
            'testCaseByKey',
            'testCaseHideDeprecated',
        ]);
        expect(outcome.message).toMatch(/Unavailable on this QC-Link/);
        expect(outcome.message).toContain('requirement text search');
        expect(outcome.message).toContain('1.2');
    });

    it('[FR-12] AC-12.1: a QC-Link on 1.3 lacks the 2.x capabilities and the message says so, without naming introspection', async () => {
        stubFetch(async () => versionBody('1.3'));

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(true);
        expect(missingFeatures('1.3')).toEqual(['tokenIntrospection', 'testCaseByKey', 'testCaseHideDeprecated']);
        expect(outcome.message).toMatch(/Unavailable on this QC-Link/);
        expect(outcome.message).toContain('reading a test case by its key');
        expect(outcome.message).not.toContain('permission and expiry');
        expect(outcome.message).toContain(NEWEST_USED_CONTRACT);
    });

    it('[FR-12] AC-12.1 / AC-5.5 / AC-5.6: a QC-Link on the contract this client was built against reports no missing capability', async () => {
        stubFetch(async () => versionBody(NEWEST_USED_CONTRACT));

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(true);
        expect(missingFeatures(NEWEST_USED_CONTRACT)).toEqual([]);
        expect(outcome.message).not.toMatch(/Unavailable/);
        expect(outcome.message).toContain(NEWEST_USED_CONTRACT);
    });

    it('[FR-12] AC-12.1: a QC-Link on contract 2.0 has the 1.x filters and lacks only what 2.5+ added', async () => {
        stubFetch(async () => versionBody('2.0'));

        const outcome = await checkContractVersion(API_URL);

        expect(outcome.compatible).toBe(true);
        expect(missingFeatures('2.0')).toEqual(['tokenIntrospection', 'testCaseByKey', 'testCaseHideDeprecated']);
        expect(outcome.message).toContain('speaks API contract 2.0');
        expect(outcome.message).not.toContain('requirement text search');
        expect(outcome.message).not.toContain('narrowing issues');
    });
});

describe('feature 134: the 2.23 and 2.24 capabilities', () => {
    it('[NFR-2] each capability turns on at the minor that introduced it', () => {
        for (const feature of ['caseLinkResults', 'caseCustomPropertiesPatch', 'caseIssues'] as const) {
            expect(supportsFeature('2.22', feature)).toBe(false);
            expect(supportsFeature('2.23', feature)).toBe(true);
        }
        for (const feature of ['caseSourceId', 'caseCustomPropertyFilter', 'caseSync'] as const) {
            expect(supportsFeature('2.23', feature)).toBe(false);
            expect(supportsFeature('2.24', feature)).toBe(true);
            expect(supportsFeature('3.0', feature)).toBe(false);
        }
        // Moves with each feature that adopts a newer contract; 135 Phase B takes it to 2.25 (see the describe below).
        expect(supportsFeature('2.24', 'caseSync')).toBe(true);
    });

    it('[FR-8] AC-8.4: a QC-Link on 2.18 starts without listing the new capabilities as unavailable', async () => {
        stubFetch(async () => versionBody('2.18'));
        const outcome = await checkContractVersion(API_URL);
        expect(outcome.compatible).toBe(true);
        expect(outcome.message).not.toMatch(/source ID|bulk|patching|custom-field value/);
        expect(missingFeatures('2.18')).toEqual([]);
    });
});

describe('feature 135 Phase B: the 2.25 capabilities', () => {
    const FEATURES = ['caseSyncSharedSteps', 'caseProvenance', 'caseListVersion', 'caseSyncVersionGuard', 'caseSyncFieldDiff'] as const;

    it('[FR-12] AC-12.1: each of the five capabilities turns on at 2.25 and not before', () => {
        for (const feature of FEATURES) {
            expect(CONTRACT_FEATURES[feature]).toBe('2.25');
            expect(supportsFeature('2.24', feature)).toBe(false);
            expect(supportsFeature('2.25', feature)).toBe(true);
            expect(supportsFeature('2.26', feature)).toBe(true);
            expect(supportsFeature(undefined, feature)).toBe(false);
        }
        expect(NEWEST_USED_CONTRACT).toBe('2.50');
    });

    it('[FR-12] AC-12.2: a QC-Link on 2.24 starts without listing them as unavailable (they refuse by name when used)', async () => {
        stubFetch(async () => versionBody('2.24'));
        const outcome = await checkContractVersion(API_URL);
        expect(outcome.compatible).toBe(true);
        expect(outcome.message).not.toMatch(/shared step references|version, last edit|old and new values|expectedVersionNumber|source document/);
        expect(missingFeatures('2.24')).toEqual([]);
    });
});

describe('FR-8 (feature 129): the cycleExcludeClosed contract gate', () => {
    it('[FR-8] AC-8.3: excludeClosed needs 2.22; 2.21 does not have it, 2.22 and newer do', () => {
        expect(supportsFeature('2.21', 'cycleExcludeClosed')).toBe(false);
        expect(supportsFeature('2.22', 'cycleExcludeClosed')).toBe(true);
        expect(supportsFeature('2.25', 'cycleExcludeClosed')).toBe(true);
    });

    it('[FR-8] the refusal names the feature and the contract', () => {
        expect(describeFeature('cycleExcludeClosed')).toContain('closed test cycles');
        expect(describeFeature('cycleExcludeClosed')).toContain('2.22');
    });

    it('[FR-8] it falls back rather than being listed as unavailable at startup, and the newest used contract is the one named by NEWEST_USED_CONTRACT', () => {
        expect(missingFeatures('2.18')).not.toContain('cycleExcludeClosed');
        expect(NEWEST_USED_CONTRACT).toBe('2.50');
    });
});

describe('feature 138: the caseSourceIdMissingFilter gate', () => {
    it('[FR-1] AC-1.1 / FR-2 AC-2.2: the narrowed adoption read needs contract 2.28, and an unknown version answers no', () => {
        expect(CONTRACT_FEATURES.caseSourceIdMissingFilter).toBe('2.28');
        expect(supportsFeature('2.27', 'caseSourceIdMissingFilter')).toBe(false);
        expect(supportsFeature('2.28', 'caseSourceIdMissingFilter')).toBe(true);
        expect(supportsFeature('3.0', 'caseSourceIdMissingFilter')).toBe(false);
        expect(supportsFeature(undefined, 'caseSourceIdMissingFilter')).toBe(false);
    });

    it('[FR-2] AC-2.2: it falls back to the bounded scan, so an older QC-Link does not list it as unavailable at startup', () => {
        expect(missingFeatures('2.27')).not.toContain('caseSourceIdMissingFilter');
    });
});
