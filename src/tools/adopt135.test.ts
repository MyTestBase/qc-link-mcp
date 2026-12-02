import { describe, it, expect, beforeEach } from 'vitest';
import { syncTestCases } from './syncTestCases.js';
import { createTestCase, updateTestCase } from './testCaseWrites.js';
import { listTestCases, getTestCase } from './testCases.js';
import { resetAdoptionMemo, configureSourceRepo } from './caseSupport.js';
import { fakeWriteClient, type FakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { fakeClient, ok, parse, refusalOf } from '../../tests/support/fakeClient.js';
import type { QcLinkResult } from '../client/errors.js';

/**
 * Feature 135 Phase B — the tools on QC-Link API contract 2.25, and their refusal by name below it.
 *
 * Wire shapes are those of `qc-link-backend` 135 (`contracts/sync-2.25.md`, `testCaseSyncRequest.ts`, the OpenAPI
 * document): the sync answer is a top-level `{dryRun, summary, results}`; a real created row has id/key/versionNumber 1;
 * a dry-run created row has `key: null` and no id and no versionNumber; an updated row has `changed`, `changes`
 * and `versionNumber`; a stale version is `failed` / `version_conflict` with `storedVersionNumber`, `updatedById`, `updatedAt`.
 */
const CASES = '/projects/p1/test-cases';
const SYNC = `${CASES}/sync`;
const GROUPS = '/projects/p1/shared-steps';
const G_LOGIN = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

type Body = { sourceRepo: string; dryRun?: boolean; cases: Array<Record<string, unknown>> };
type Row = Record<string, unknown>;

interface Wired {
    readonly fake: FakeWriteClient;
    readonly requests: string[];
    readonly bodies: Body[];
}

const wire = (opts: { answer?: (body: Body, dry: boolean) => Row[]; contract: string; reads?: Record<string, QcLinkResult<unknown>> }): Wired => {
    const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }), ...(opts.reads ?? {}) }, {}, opts.contract);
    const requests: string[] = [];
    const bodies: Body[] = [];
    const c = fake.client as unknown as Record<string, unknown>;
    const get = c.get as (p: string, q?: Record<string, string | number | undefined>) => Promise<QcLinkResult<unknown>>;
    c.get = async (p: string, q?: Record<string, string | number | undefined>): Promise<QcLinkResult<unknown>> => {
        requests.push(`GET ${p}`);
        return get(p, q);
    };
    c.post = async (path: string, body: unknown): Promise<QcLinkResult<unknown>> => {
        requests.push(`POST ${path}`);
        bodies.push(body as Body);
        const b = body as Body;
        const results = opts.answer ? opts.answer(b, b.dryRun === true) : [];
        return ok({ dryRun: b.dryRun === true, summary: {}, results });
    };
    return { fake, requests, bodies };
};

interface Done {
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    versionConflicts?: number;
    changesNote?: string;
    results: Row[];
}
interface Preview {
    preview: true;
    wouldUpdate: number;
    failed: number;
    results: Row[];
}

beforeEach(() => {
    resetAdoptionMemo();
    configureSourceRepo('');
});

describe('[FR-12] AC-12.1: below contract 2.25 every Phase B input is refused by name and nothing is sent', () => {
    const cases: Array<[string, Row]> = [
        ['a sharedStep step', { steps: [{ sharedStep: 'Log in' }] }],
        ['a provenance argument', { area: 'POA' }],
        ['expectedVersionNumber', { expectedVersionNumber: 3 }],
    ];
    for (const [label, extra] of cases) {
        it(`[FR-12] AC-12.1 / AC-7.4 / AC-8.4: sync_test_cases on 2.24 refuses ${label}, naming the contract, with no request`, async () => {
            const w = wire({ contract: '2.24' });
            const out = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'TC-1', title: 'T', ...extra }] }));
            expect(out.reason).toBe('unsupported');
            expect(out.text).toContain('TC-1');
            expect(out.text).toContain('contract 2.25 or newer');
            expect(out.text).toContain(Object.keys(extra)[0] === 'steps' ? 'sharedStep' : Object.keys(extra)[0] as string);
            expect(w.requests).toEqual([]);
        });
    }

    it('[FR-12] AC-12.1: create_test_case and update_test_case refuse a provenance argument below 2.25, with no request', async () => {
        const w = fakeWriteClient({}, {}, '2.24');
        const made = refusalOf(await createTestCase.run(w.client, { projectId: 'p1', title: 'T', blockedBy: 'PAY-1' }));
        const changed = refusalOf(await updateTestCase.run(w.client, { projectId: 'p1', testCaseId: 'tc-1', rationale: 'why' }));
        expect(made.text).toMatch(/blockedBy.*contract 2\.25 or newer/);
        expect(changed.text).toMatch(/rationale.*contract 2\.25 or newer/);
        expect(w.reads).toEqual([]);
        expect(w.writes).toEqual([]);
    });

    it('[FR-12] AC-12.1 / FR-9 AC-9.3: list_test_cases refuses updatedSince below 2.25, with no request', async () => {
        const { client, calls } = fakeClient({}, '2.24');
        const out = refusalOf(await listTestCases.run(client, { projectId: 'p1', updatedSince: '2026-11-05' }));
        expect(out.text).toMatch(/updatedSince.*contract 2\.25 or newer/);
        expect(calls).toEqual([]);
    });

    it('[FR-12] AC-12.2: a sync that uses no Phase B input sends exactly what it sent on 2.24 (no provenance, version or reference key)', async () => {
        const w = wire({ contract: '2.24', answer: (b) => b.cases.map((c, i) => ({ sourceId: c.sourceId, outcome: 'unchanged', id: `i${i}`, key: `K-${i}` })) });
        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'TC-1', title: 'T', steps: [{ action: 'Open' }] }] }));
        expect(done.unchanged).toBe(1);
        const sent = w.bodies[0]?.cases[0] as Row;
        expect(Object.keys(sent).sort()).toEqual(['sourceId', 'steps', 'title']);
        expect(sent.steps).toEqual([{ action: 'Open' }]);
        expect(done.results[0]).not.toHaveProperty('versionNumber');
    });

    it('[FR-12] AC-12.2: list_test_cases and get_test_case on 2.24 show no Phase B keys', async () => {
        const row = { id: 'tc-1', key: 'K-1', title: 'T', currentVersionNumber: 4, updatedAt: '2026-11-05T00:00:00Z', updatedById: 'u1', sourceArea: 'POA' };
        const listed = fakeClient({ [CASES]: ok({ data: [row], total: 1 }), '/projects/p1/test-folders': ok([]) }, '2.24');
        const page = parse<{ items: Row[] }>(await listTestCases.run(listed.client, { projectId: 'p1' }));
        expect(page.items[0]).not.toHaveProperty('versionNumber');
        expect(page.items[0]).not.toHaveProperty('updatedBy');

        const one = fakeClient({ [`${CASES}/tc-1`]: ok({ data: { ...row, typedSteps: [] } }), '/projects/p1/test-folders': ok([]), '/projects/p1/custom-fields': ok([]), '/issues': ok({ data: [], meta: { total: 0 } }) }, '2.24');
        const detail = parse<Row>(await getTestCase.run(one.client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(detail).not.toHaveProperty('sourceArea');
        expect(detail).not.toHaveProperty('sourceDocumentPath');
    });
});

describe('[FR-8] AC-8.3 / [FR-9] AC-9.3: arguments are validated at the boundary', () => {
    it('[FR-8] AC-8.3: create_test_case refuses a blank or over-long provenance value before any request', () => {
        expect(createTestCase.schema.safeParse({ projectId: 'p1', title: 'T', area: '   ' }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ projectId: 'p1', title: 'T', blockedBy: 'x'.repeat(501) }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ projectId: 'p1', title: 'T', sourceDocumentPath: 'x'.repeat(1000), rationale: 'r'.repeat(5000), area: null }).success).toBe(true);
        expect(updateTestCase.schema.safeParse({ projectId: 'p1', testCaseId: 'a', surface: 3 }).success).toBe(false);
    });

    it('[FR-9] AC-9.3: updatedSince must be an ISO 8601 date-time with Z or an offset, or a date', () => {
        for (const good of ['2026-11-05', '2026-11-05T10:00:00Z', '2026-11-05T15:30:00+05:30', '2026-11-05T10:00:00.123Z']) {
            expect(listTestCases.schema.safeParse({ projectId: 'p1', updatedSince: good }).success, good).toBe(true);
        }
        for (const bad of ['yesterday', '2026-11-05T10:00:00', '2026-13-01', '2026-02-30', '05/11/2026', '2026-11-05 10:00:00Z', '']) {
            expect(listTestCases.schema.safeParse({ projectId: 'p1', updatedSince: bad }).success, bad).toBe(false);
        }
    });

    it('[FR-10] AC-10.1: expectedVersionNumber must be an integer of at least 1', () => {
        const schema = syncTestCases.schema;
        const make = (v: unknown): boolean => schema.safeParse({ projectId: 'p1', cases: [{ sourceId: 'A', title: 'T', expectedVersionNumber: v }] }).success;
        expect(make(1)).toBe(true);
        expect(make(0)).toBe(false);
        expect(make(1.5)).toBe(false);
        expect(make('3')).toBe(false);
    });

    it('[FR-8] AC-8.3: a sync case with a blank provenance value is not refused at the boundary (QC-Link fails that case, naming the field)', () => {
        const ok2 = syncTestCases.schema.safeParse({ projectId: 'p1', cases: [{ sourceId: 'A', title: 'T', area: '' }] });
        expect(ok2.success).toBe(true);
    });
});

describe('[FR-7] AC-7.1 / AC-7.2: references in a sync on 2.25', () => {
    it('[FR-7] AC-7.1: {sharedStep} is resolved to {sharedStepGroupId} in its position, mixed with inline steps', async () => {
        const w = wire({
            contract: '2.25',
            reads: { [GROUPS]: ok({ data: [{ id: G_LOGIN, name: 'Log in as Property Owner', stepCount: 3, usageCount: 1 }] }) },
            answer: (b) => b.cases.map((c, i) => ({ sourceId: c.sourceId, outcome: 'unchanged', id: `i${i}`, key: `K-${i}`, versionNumber: 2 })),
        });
        const done = parse<Done>(
            await syncTestCases.run(w.fake.client, {
                projectId: 'p1',
                cases: [{ sourceId: 'TC-1', title: 'T', steps: [{ sharedStep: 'Log in as Property Owner' }, { action: 'Open the ledger', expectedResult: 'Shown' }] }],
            })
        );
        expect(done.unchanged).toBe(1);
        expect((w.bodies[0]?.cases[0] as Row).steps).toEqual([{ sharedStepGroupId: G_LOGIN }, { action: 'Open the ledger', expectedResult: 'Shown' }]);
        expect(w.requests.filter((r) => r === `GET ${GROUPS}`)).toHaveLength(1);
    });

    it('[FR-7] AC-7.1: a name that is no live group fails only that case, naming the step; the other cases are sent', async () => {
        const w = wire({
            contract: '2.25',
            reads: { [GROUPS]: ok({ data: [{ id: G_LOGIN, name: 'Log in as Property Owner', stepCount: 3, usageCount: 0 }] }) },
            answer: (b) => b.cases.map((c, i) => ({ sourceId: c.sourceId, outcome: 'unchanged', id: `i${i}`, key: `K-${i}`, versionNumber: 1 })),
        });
        const done = parse<Done>(
            await syncTestCases.run(w.fake.client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'A', title: 'a' },
                    { sourceId: 'B', title: 'b', steps: [{ action: 'x' }, { sharedStep: 'Log in as Property Owners' }] },
                    { sourceId: 'C', title: 'c', steps: [{ sharedStep: G_LOGIN }] },
                ],
            })
        );
        expect(done.results.map((r) => [r.sourceId, r.outcome])).toEqual([['A', 'unchanged'], ['B', 'failed'], ['C', 'unchanged']]);
        expect(String(done.results[1]?.reason)).toContain('shared_step_not_found');
        expect(String(done.results[1]?.reason)).toContain('steps[1]');
        expect(String(done.results[1]?.reason)).toContain('Log in as Property Owner');
        expect(done.failed).toBe(1);
        expect(w.bodies[0]?.cases.map((c) => c.sourceId)).toEqual(['A', 'C']);
    });

    it('[FR-7] AC-7.1: when every case fails to resolve, no sync request is made', async () => {
        const w = wire({ contract: '2.25', reads: { [GROUPS]: ok({ data: [] }) } });
        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'B', title: 'b', steps: [{ sharedStep: 'Nope' }] }] }));
        expect(done.failed).toBe(1);
        expect(w.requests.some((r) => r.startsWith('POST'))).toBe(false);
    });

    it('[FR-7] AC-7.3: an inline-over-reference case shows steps changed in the preview, before anything is written', async () => {
        const rows = Array.from({ length: 51 }, (_, i) => ({
            sourceId: `T-${i}`,
            outcome: 'updated',
            id: `i${i}`,
            key: `K-${i}`,
            changed: ['steps'],
            changes: { steps: { from: [{ sharedStepGroupId: G_LOGIN }], to: [{ action: 'Log in', testData: '', expectedResult: '' }] } },
            versionNumber: 4,
        }));
        const w = wire({ contract: '2.25', answer: () => rows });
        const preview = parse<Preview>(
            await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: rows.map((r) => ({ sourceId: r.sourceId, title: 't', steps: [{ action: 'Log in' }] })) })
        );
        expect(preview.preview).toBe(true);
        expect((preview.results[0]?.changes as Row).steps).toEqual(rows[0]?.changes.steps);
        expect(w.requests.filter((r) => r === `POST ${SYNC}`)).toHaveLength(1);
        expect(w.bodies[0]?.dryRun).toBe(true);
    });
});

describe('[FR-8] AC-8.1 / AC-8.2: provenance on 2.25', () => {
    it('[FR-8] AC-8.1: a sync case sends the six values under QC-Link\'s names, and null clears', async () => {
        const w = wire({ contract: '2.25', answer: (b) => b.cases.map((c, i) => ({ sourceId: c.sourceId, outcome: 'unchanged', id: `i${i}`, key: `K-${i}`, versionNumber: 1 })) });
        await syncTestCases.run(w.fake.client, {
            projectId: 'p1',
            cases: [{ sourceId: 'A', title: 'T', sourceDocumentPath: 'docs/a.md', area: 'POA', surface: 'web', declaredStatus: 'automated', rationale: 'why', blockedBy: null }],
        });
        const sent = w.bodies[0]?.cases[0] as Row;
        expect(sent).toMatchObject({
            sourceDocumentPath: 'docs/a.md',
            sourceArea: 'POA',
            sourceSurface: 'web',
            sourceDeclaredStatus: 'automated',
            sourceRationale: 'why',
            sourceBlockedBy: null,
        });
        expect(sent).not.toHaveProperty('area');
    });

    it('[FR-8] AC-8.3: an over-limit value fails that case with validation_error naming the field, and the others go on', async () => {
        const w = wire({
            contract: '2.25',
            answer: (b) =>
                b.cases.map((c, i) =>
                    c.sourceId === 'BAD'
                        ? { sourceId: 'BAD', outcome: 'failed', code: 'validation_error', reason: 'sourceArea must be at most 200 characters' }
                        : { sourceId: c.sourceId, outcome: 'unchanged', id: `i${i}`, key: `K-${i}`, versionNumber: 1 }
                ),
        });
        const done = parse<Done>(
            await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'BAD', title: 'T', area: 'x'.repeat(300) }, { sourceId: 'OK', title: 'T' }] })
        );
        expect(done.results[0]).toMatchObject({ sourceId: 'BAD', outcome: 'failed' });
        expect(String(done.results[0]?.reason)).toContain('sourceArea');
        expect(done.results[1]?.outcome).toBe('unchanged');
    });

    it('[FR-8] AC-8.1: create_test_case sends the provenance under QC-Link\'s names and drops a null (nothing to clear on a new case)', async () => {
        const w = fakeWriteClient({}, { [`POST ${CASES}`]: ok({ data: { id: 'c1', key: 'K-1', title: 'T', status: 'ready' } }) }, '2.25');
        await createTestCase.run(w.client, { projectId: 'p1', title: 'T', sourceDocumentPath: 'docs/a.md', area: 'POA', blockedBy: null });
        expect(w.writes[0]?.body).toMatchObject({ sourceDocumentPath: 'docs/a.md', sourceArea: 'POA' });
        expect(w.writes[0]?.body).not.toHaveProperty('sourceBlockedBy');
    });

    const stored = { id: 'tc-1', key: 'K-1', title: 'T', currentVersionNumber: 3, typedSteps: [], sourceArea: 'POA', sourceBlockedBy: null };

    it('[FR-8] AC-8.2: update_test_case with the values the case already holds writes nothing (provenance alone is a valid change)', async () => {
        const w = fakeWriteClient({ [`${CASES}/tc-1`]: ok({ data: stored }) }, {}, '2.25');
        const out = parse<{ updated: boolean }>(await updateTestCase.run(w.client, { projectId: 'p1', testCaseId: 'tc-1', area: 'POA', blockedBy: null }));
        expect(out.updated).toBe(false);
        expect(w.writes).toEqual([]);
    });

    it('[FR-8] AC-8.2: a changed value is sent under its QC-Link name with the version read, and named in changed', async () => {
        const w = fakeWriteClient({ [`${CASES}/tc-1`]: ok({ data: stored }) }, { [`PUT ${CASES}/tc-1`]: ok({ data: { ...stored, sourceArea: 'LED', currentVersionNumber: 3 } }) }, '2.25');
        const out = parse<{ updated: boolean; changed: string[] }>(await updateTestCase.run(w.client, { projectId: 'p1', testCaseId: 'tc-1', area: 'LED', rationale: 'because' }));
        expect(out.changed).toEqual(['sourceArea', 'sourceRationale']);
        expect(w.writes[0]?.body).toEqual({ sourceArea: 'LED', sourceRationale: 'because', expectedVersionNumber: 3 });
    });

    it('[FR-8] AC-8.1: get_test_case reads the six values back under QC-Link\'s names, null where unset', async () => {
        const one = fakeClient(
            {
                [`${CASES}/tc-1`]: ok({ data: { ...stored, issues: [], sourceDocumentPath: 'docs/a.md' } }),
                '/projects/p1/test-folders': ok([]),
                '/projects/p1/custom-fields': ok([]),
            },
            '2.25'
        );
        const detail = parse<Row>(await getTestCase.run(one.client, { projectId: 'p1', testCaseId: 'tc-1' }));
        expect(detail).toMatchObject({ sourceDocumentPath: 'docs/a.md', sourceArea: 'POA', sourceSurface: null, sourceDeclaredStatus: null, sourceRationale: null, sourceBlockedBy: null });
    });
});

describe('[FR-9] AC-9.1 / AC-9.2: list_test_cases on 2.25', () => {
    it('[FR-9] AC-9.1 / AC-9.2: rows carry version, last save and editor, and updatedSince is sent beside the other filters', async () => {
        const { client, calls } = fakeClient(
            {
                [CASES]: ok({ data: [{ id: 'tc-1', key: 'K-1', title: 'T', currentVersionNumber: 4, updatedAt: '2026-11-05T09:12:44.000Z', updatedById: 'u-1' }], total: 1 }),
                '/projects/p1/test-folders': ok([]),
            },
            '2.25'
        );
        const page = parse<{ items: Row[] }>(await listTestCases.run(client, { projectId: 'p1', status: 'ready', updatedSince: '2026-11-05T00:00:00Z' }));
        expect(page.items[0]).toMatchObject({ versionNumber: 4, updatedAt: '2026-11-05T09:12:44.000Z', updatedBy: 'u-1' });
        expect(calls[0]?.query).toMatchObject({ status: 'ready', updatedSince: '2026-11-05T00:00:00Z' });
    });

    it('[FR-9] AC-9.1: a row QC-Link gives no editor for reads null, never invented', async () => {
        const { client } = fakeClient({ [CASES]: ok({ data: [{ id: 'tc-1', key: 'K-1', title: 'T' }], total: 1 }), '/projects/p1/test-folders': ok([]) }, '2.25');
        const page = parse<{ items: Row[] }>(await listTestCases.run(client, { projectId: 'p1' }));
        expect(page.items[0]).toMatchObject({ versionNumber: null, updatedAt: null, updatedBy: null });
    });
});

describe('[FR-10] AC-10.1..AC-10.5: the version guard', () => {
    const answer = (b: Body, dry: boolean): Row[] =>
        b.cases.map((c, i) => {
            if (c.sourceId === 'STALE') {
                return { sourceId: 'STALE', outcome: 'failed', code: 'version_conflict', reason: 'expectedVersionNumber 3 does not match the stored version 4', storedVersionNumber: 4, updatedById: 'u-9', updatedAt: '2026-11-05T09:12:44.000Z' };
            }
            if (c.sourceId === 'NEW') return dry ? { sourceId: 'NEW', outcome: 'created', key: null } : { sourceId: 'NEW', outcome: 'created', id: 'n1', key: 'K-9', versionNumber: 1 };
            return { sourceId: c.sourceId, outcome: 'updated', id: `i${i}`, key: `K-${i}`, changed: ['title'], changes: { title: { from: 'a', to: 'b' } }, versionNumber: dry ? 6 : 6 };
        });

    it('[FR-10] AC-10.1 / AC-10.2: a stale case is reported version_conflict with the stored version and last editor; the others are written; nothing is retried', async () => {
        const w = wire({ contract: '2.25', answer });
        const done = parse<Done>(
            await syncTestCases.run(w.fake.client, {
                projectId: 'p1',
                cases: [
                    { sourceId: 'STALE', title: 'x', expectedVersionNumber: 3 },
                    { sourceId: 'OK', title: 'b', expectedVersionNumber: 5 },
                    { sourceId: 'NEW', title: 'n' },
                ],
            })
        );
        expect(done.versionConflicts).toBe(1);
        expect(done.failed).toBe(1);
        expect(done.updated).toBe(1);
        expect(done.created).toBe(1);
        expect(done.results[0]).toMatchObject({ sourceId: 'STALE', outcome: 'failed', storedVersionNumber: 4, updatedBy: 'u-9', updatedAt: '2026-11-05T09:12:44.000Z' });
        expect(String(done.results[0]?.reason)).toContain('version_conflict');
        expect(String(done.results[0]?.reason)).toContain('without expectedVersionNumber');
        // one dry run, one real call: the conflict is never re-sent (AC-10.1)
        expect(w.bodies).toHaveLength(2);
        expect((w.bodies[0]?.cases[0] as Row).expectedVersionNumber).toBe(3);
        expect((w.bodies[1]?.cases[1] as Row).expectedVersionNumber).toBe(5);
    });

    it('[FR-10] AC-10.3: every created, updated or unchanged row carries its versionNumber', async () => {
        const w = wire({ contract: '2.25', answer });
        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'OK', title: 'b' }, { sourceId: 'NEW', title: 'n' }] }));
        expect(done.results.map((r) => r.versionNumber)).toEqual([6, 1]);
    });

    it('[FR-10] AC-10.4: a case sent without a version is written as before (no expectedVersionNumber on the wire)', async () => {
        const w = wire({ contract: '2.25', answer });
        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'OK', title: 'b' }] });
        expect(w.bodies[1]?.cases[0]).not.toHaveProperty('expectedVersionNumber');
    });

    it('[FR-10] AC-10.5: the preview reports a conflict as the real run would, and a dry-run created row carries no version', async () => {
        const many = Array.from({ length: 52 }, (_, i) => ({ sourceId: i === 0 ? 'STALE' : `N-${i}`, title: 't', ...(i === 0 ? { expectedVersionNumber: 3 } : {}) }));
        const w = wire({
            contract: '2.25',
            answer: (b, dry) => b.cases.map((c, i) => (c.sourceId === 'STALE' ? (answer(b, dry)[i] as Row) : { sourceId: c.sourceId, outcome: 'created', key: null })),
        });
        const preview = parse<Preview>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: many }));
        expect(preview.preview).toBe(true);
        expect(preview.failed).toBe(1);
        expect(preview.results[0]).toMatchObject({ outcome: 'failed', storedVersionNumber: 4 });
        expect(preview.results[1]).not.toHaveProperty('versionNumber');
        expect(preview.results[1]).not.toHaveProperty('key');
    });
});

describe('[FR-11] AC-11.1..AC-11.3: the field-level preview', () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ sourceId: `U-${i}`, title: 'new title' }));
    const updated = (long = false): Row[] =>
        many.map((c, i) => ({
            sourceId: c.sourceId,
            outcome: 'updated',
            id: `i${i}`,
            key: `K-${i}`,
            changed: ['title'],
            changes: { title: { from: long ? 'x'.repeat(500) : 'old title', to: 'new title', ...(long ? { truncated: true } : {}) } },
            versionNumber: 2,
        }));

    it('[FR-11] AC-11.1 / AC-11.2: each updated row lists the stored and new value; more than 50 writes still needs confirmWrites', async () => {
        const w = wire({ contract: '2.25', answer: () => updated() });
        const preview = parse<Preview & { next: string }>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: many }));
        expect(preview.preview).toBe(true);
        expect(preview.wouldUpdate).toBe(51);
        expect(preview.next).toContain('confirmWrites: 51');
        expect(preview.results[0]?.changes).toEqual({ title: { from: 'old title', to: 'new title' } });
        expect(w.bodies).toHaveLength(1);
    });

    it('[FR-11] AC-11.1: long text arrives cut and marked truncated, and the answer says the length', async () => {
        const w = wire({ contract: '2.25', answer: () => updated(true) });
        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: many, confirmWrites: 51 }));
        expect((done.results[0]?.changes as Record<string, Row>).title).toMatchObject({ truncated: true });
        expect(done.changesNote).toContain('500');
    });

    it('[FR-11] AC-11.3: on 2.24 the preview lists field names only, as before', async () => {
        const w = wire({ contract: '2.24', answer: () => updated().map((row) => ({ sourceId: row.sourceId, outcome: row.outcome, id: row.id, key: row.key, changed: row.changed })) });
        const preview = parse<Preview>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: many }));
        expect(preview.results[0]).toMatchObject({ changed: ['title'] });
        expect(preview.results[0]).not.toHaveProperty('changes');
    });
});
