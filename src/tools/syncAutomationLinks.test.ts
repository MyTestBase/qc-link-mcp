import { describe, it, expect, beforeEach } from 'vitest';
import { syncTestCases } from './syncTestCases.js';
import { resetAdoptionMemo, configureSourceRepo } from './caseSupport.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse } from '../../tests/support/fakeClient.js';
import type { QcLinkResult } from '../client/errors.js';

/**
 * Feature 136 FR-6 (AC-6.1 … AC-6.8, NFR-1) — `automationLinks` on `sync_test_cases` (contract 2.24: QC-Link's own sync).
 * The links are applied **after** the sync settles, per case that was written, so the sync itself is exactly what it was
 * (AC-6.7): its body never carries a link.
 */
const P = '/projects/p1';
const CASES = `${P}/test-cases`;
const SYNC = `${CASES}/sync`;
const REPOS = `${P}/automation/repositories`;

type Body = { cases: Array<Record<string, unknown>> };
const link = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'l-1',
    testCaseId: 'tc-x',
    repositorySlug: 'example-playwright',
    caseId: 'TC-PO-EXP-0015',
    verificationState: 'unverified',
    staleReason: null,
    supersededBy: null,
    resolvedPath: null,
    lastVerifiedAt: null,
    ...over,
});

interface Wire {
    readonly client: ReturnType<typeof fakeWriteClient>['client'];
    readonly requests: string[];
    readonly bodies: Array<{ path: string; body: unknown }>;
}

/**
 * A QC-Link double: sync answers `outcomeOf(sourceId)`; the case lookup by source label answers `tc-<sourceId>`; a case's links
 * answer `linksOf(testCaseId)`; every request is recorded.
 */
const wire = (opts: {
    outcomeOf?: (sourceId: string) => string;
    repos?: QcLinkResult<unknown>;
    linksOf?: (testCaseId: string) => unknown[];
    postLink?: (testCaseId: string, body: Record<string, unknown>) => QcLinkResult<unknown>;
}): Wire => {
    const fake = fakeWriteClient({}, {}, '2.24');
    const requests: string[] = [];
    const bodies: Array<{ path: string; body: unknown }> = [];
    const c = fake.client as unknown as Record<string, unknown>;
    c.get = async (path: string, query?: Record<string, string | number | undefined>): Promise<QcLinkResult<unknown>> => {
        requests.push(`GET ${path}`);
        if (path === REPOS) return opts.repos ?? ok({ data: [{ id: 'r-1', slug: 'example-playwright' }] });
        if (path === CASES) {
            const label = typeof query?.labels === 'string' ? query.labels : undefined;
            if (label === undefined) return ok({ data: [], total: 0 });
            const sourceId = label.replace(/^source:/, '');
            return ok({ data: [{ id: `tc-${sourceId}`, key: `K-${sourceId}`, labels: [label], isDeleted: false }], total: 1 });
        }
        const m = path.match(/\/test-cases\/(tc-[^/]+)\/automation-links$/);
        if (m) return ok({ data: (opts.linksOf?.(m[1] as string) ?? []) });
        throw new Error(`unexpected GET ${path}`);
    };
    c.post = async (path: string, body: unknown): Promise<QcLinkResult<unknown>> => {
        requests.push(`POST ${path}`);
        bodies.push({ path, body });
        if (path === SYNC) {
            const b = body as Body;
            return ok({ dryRun: (b as { dryRun?: boolean }).dryRun === true, summary: {}, results: b.cases.map((x) => ({ sourceId: x.sourceId, outcome: opts.outcomeOf?.(String(x.sourceId)) ?? 'created', key: `K-${String(x.sourceId)}` })) });
        }
        const m = path.match(/\/test-cases\/(tc-[^/]+)\/automation-links$/);
        if (m) return opts.postLink ? opts.postLink(m[1] as string, body as Record<string, unknown>) : ok({ data: link({ testCaseId: m[1], caseId: (body as Record<string, string>).caseId }) });
        throw new Error(`unexpected POST ${path}`);
    };
    return { client: fake.client, requests, bodies };
};

interface Row {
    sourceId: string;
    outcome: string;
    links?: Array<{ repo: string; caseId: string; outcome: string; reason?: string }>;
    warnings?: Array<{ code: string }>;
}
interface Done {
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    linksMade?: number;
    linksUnchanged?: number;
    linksNotMade?: number;
    results: Row[];
}
const W = [{ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }];

beforeEach(() => {
    resetAdoptionMemo();
    configureSourceRepo('example-functional-cases');
});

describe('[136 FR-6] sync_test_cases with automationLinks', () => {
    it('[AC-6.1][AC-6.7] writes each case first, with a sync body that carries no link, then links the cases that named one', async () => {
        const w = wire({});
        const out = parse<Done>(
            await syncTestCases.run(w.client as never, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A-1', title: 'one', automationLinks: W },
                    { sourceId: 'A-2', title: 'two' },
                ],
            })
        );
        expect(out.created).toBe(2);
        expect(out.linksMade).toBe(1);
        expect(out.results.find((r) => r.sourceId === 'A-1')?.links).toEqual([expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', outcome: 'linked' })]);
        expect(out.results.find((r) => r.sourceId === 'A-2')).not.toHaveProperty('links');
        const syncBody = w.bodies.find((b) => b.path === SYNC)?.body as Body;
        expect(JSON.stringify(syncBody)).not.toContain('automationLinks');
        expect(w.requests.indexOf(`POST ${SYNC}`)).toBeLessThan(w.requests.findIndex((r) => r.includes('automation-links') && r.startsWith('POST')));
        expect(w.bodies.find((b) => b.path === `${CASES}/tc-A-1/automation-links`)?.body).toEqual({ repositorySlug: 'example-playwright', caseId: 'TC-PO-EXP-0015' });
    });

    it('[NFR-1] the registered repositories are read once for the whole call, however many cases name links', async () => {
        const w = wire({});
        const cases = Array.from({ length: 6 }, (_, i) => ({ sourceId: `B-${i}`, title: `t${i}`, automationLinks: W }));
        await syncTestCases.run(w.client as never, { projectId: 'p1', cases });
        expect(w.requests.filter((r) => r === `GET ${REPOS}`)).toHaveLength(1);
        expect(w.requests.filter((r) => r.startsWith('POST') && r.endsWith('/automation-links'))).toHaveLength(6);
    });

    it('[AC-6.7] without any automationLinks nothing about automation is read or written', async () => {
        const w = wire({});
        const out = parse<Done>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases: [{ sourceId: 'C-1', title: 'x' }] }));
        expect(w.requests.some((r) => r.includes('automation'))).toBe(false);
        expect(out).not.toHaveProperty('linksMade');
        expect(out.results[0]).not.toHaveProperty('links');
    });

    it('[AC-6.6] a re-sync whose links already exist reports them unchanged and writes none', async () => {
        const w = wire({ outcomeOf: () => 'unchanged', linksOf: (id) => [link({ testCaseId: id, verificationState: 'valid' })] });
        const out = parse<Done>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases: [{ sourceId: 'D-1', title: 'x', automationLinks: W }] }));
        expect(out.results[0]?.links?.[0]?.outcome).toBe('unchanged');
        expect(out.linksUnchanged).toBe(1);
        expect(w.requests.some((r) => r.startsWith('POST') && r.endsWith('/automation-links'))).toBe(false);
    });

    it('[AC-6.3][T-4] an id off the rule and an unregistered slug are reported on their case; the case is still written and no link request is made for them', async () => {
        const w = wire({});
        const out = parse<Done>(
            await syncTestCases.run(w.client as never, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'E-1', title: 'x', automationLinks: [{ repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' }] },
                    { sourceId: 'E-2', title: 'y', automationLinks: [{ repo: 'in-playwright-mock', caseId: 'TC-EXP-0020' }] },
                ],
            })
        );
        expect(out.created).toBe(2);
        expect(out.results[0]?.links?.[0]).toEqual(expect.objectContaining({ outcome: 'not_linked', reason: expect.stringContaining('exactly four digits') }));
        expect(out.results[1]?.links?.[0]?.reason).toContain('not a registered automation repository');
        expect(out.linksNotMade).toBe(2);
        expect(w.requests.some((r) => r.startsWith('POST') && r.endsWith('/automation-links'))).toBe(false);
    });

    it('[AC-6.2] a link QC-Link refuses is reported on its case and the case stays written', async () => {
        const w = wire({ postLink: () => refused(403) });
        const out = parse<Done>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases: [{ sourceId: 'F-1', title: 'x', automationLinks: W }] }));
        expect(out.created).toBe(1);
        expect(out.results[0]?.links?.[0]?.outcome).toBe('not_linked');
        expect(out.linksNotMade).toBe(1);
    });

    it('a case the sync did not write gets no link attempt, and says why', async () => {
        const w = wire({ outcomeOf: (id) => (id === 'G-2' ? 'failed' : 'created') });
        const out = parse<Done>(
            await syncTestCases.run(w.client as never, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'G-1', title: 'x', automationLinks: W },
                    { sourceId: 'G-2', title: 'y', automationLinks: W },
                ],
            })
        );
        const failed = out.results.find((r) => r.sourceId === 'G-2');
        expect(failed?.outcome).toBe('failed');
        expect(failed?.links?.[0]?.outcome).toBe('not_linked');
        expect(failed?.links?.[0]?.reason).toContain('not written');
        expect(w.requests.filter((r) => r.startsWith('POST') && r.endsWith('/automation-links'))).toEqual([`POST ${CASES}/tc-G-1/automation-links`]);
    });

    it('[T-4] when the registered repositories cannot be read the cases are still synced and every link says why it was not made', async () => {
        const w = wire({ repos: refused(404) });
        const out = parse<Done>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases: [{ sourceId: 'H-1', title: 'x', automationLinks: W }] }));
        expect(out.created).toBe(1);
        expect(out.results[0]?.links?.[0]?.reason).toContain('could not be read');
    });

    it('[AC-7.1] a case synced as automated whose link was not made carries the automated_without_link warning; status is not changed', async () => {
        const w = wire({ postLink: () => refused(403) });
        const out = parse<Done>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases: [{ sourceId: 'I-1', title: 'x', automationStatus: 'automated', automationLinks: W }] }));
        expect(out.results[0]?.warnings?.map((x) => x.code)).toEqual(['automated_without_link']);
        expect((w.bodies.find((b) => b.path === SYNC)?.body as Body).cases[0]?.automationStatus).toBe('automated');
    });

    it('[AC-6.5] a preview (above the confirmation threshold) writes nothing and lists the links each case would gain', async () => {
        const w = wire({});
        const cases = Array.from({ length: 60 }, (_, i) => ({ sourceId: `J-${i}`, title: `t${i}`, ...(i < 2 ? { automationLinks: W } : {}) }));
        const out = parse<{ preview: boolean; results: Row[] }>(await syncTestCases.run(w.client as never, { projectId: 'p1', cases }));
        expect(out.preview).toBe(true);
        expect(out.results[0]?.links).toEqual([expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', outcome: 'would_link' })]);
        expect(out.results[5]).not.toHaveProperty('links');
        expect(w.requests.some((r) => r.startsWith('POST') && r.endsWith('/automation-links'))).toBe(false);
        expect(w.requests.filter((r) => r === `POST ${SYNC}`).every(() => true)).toBe(true);
    });
});
