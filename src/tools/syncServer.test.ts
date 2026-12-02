import { describe, it, expect, beforeEach } from 'vitest';
import { syncTestCases } from './syncTestCases.js';
import { resetAdoptionMemo, configureSourceRepo } from './caseSupport.js';
import { fakeWriteClient, type FakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { classifyFailure, type QcLinkResult } from '../client/errors.js';

/**
 * Feature 134 FR-6 / FR-7 — `sync_test_cases` on contract 2.24 uses QC-Link's own sync
 * (`POST /projects/:pid/test-cases/sync` → `{ dryRun, summary, results:[{sourceId, outcome, id?, key?, changed?, reason?, code?}] }`)
 * and, once per project per process, an adoption pass for cases that hold the `source:<id>` label but no source ID.
 */
const CASES = '/projects/p1/test-cases';
const SYNC = `${CASES}/sync`;

type Body = { sourceRepo: string; dryRun?: boolean; cases: Array<Record<string, unknown>> };
interface Wired {
    readonly fake: FakeWriteClient;
    /** Every request, in order, as `METHOD path`. */
    readonly requests: string[];
    /** The query of every GET, in order. */
    readonly queries: Array<Record<string, string | number | undefined> | undefined>;
}

/** A client whose sync answers by the request's `dryRun`, and which counts every request. */
const wire = (opts: {
    reads?: Record<string, QcLinkResult<unknown>>;
    answer: (body: Body, dry: boolean) => QcLinkResult<unknown>;
    puts?: (path: string, body: unknown) => QcLinkResult<unknown>;
    contract?: string;
}): Wired => {
    const fake = fakeWriteClient(opts.reads ?? { [CASES]: ok({ data: [], total: 0 }) }, {}, opts.contract ?? '2.24');
    const requests: string[] = [];
    const queries: Array<Record<string, string | number | undefined> | undefined> = [];
    const c = fake.client as unknown as Record<string, unknown>;
    const get = c.get as (p: string, q?: Record<string, string | number | undefined>) => Promise<QcLinkResult<unknown>>;
    c.get = async (p: string, q?: Record<string, string | number | undefined>): Promise<QcLinkResult<unknown>> => {
        requests.push(`GET ${p}`);
        queries.push(q);
        return get(p, q);
    };
    c.post = async (path: string, body: unknown): Promise<QcLinkResult<unknown>> => {
        requests.push(`POST ${path}`);
        (fake.writes as unknown[]).push({ method: 'POST', path, body });
        return opts.answer(body as Body, (body as Body).dryRun === true);
    };
    c.put = async (path: string, body: unknown): Promise<QcLinkResult<unknown>> => {
        requests.push(`PUT ${path}`);
        (fake.writes as unknown[]).push({ method: 'PUT', path, body });
        return opts.puts ? opts.puts(path, body) : ok({});
    };
    return { fake, requests, queries };
};

const newCases = (n: number, prefix = 'N'): Array<{ sourceId: string; title: string }> => Array.from({ length: n }, (_, i) => ({ sourceId: `${prefix}-${i}`, title: `T${i}` }));
const allAs = (body: Body, outcome: string, dry: boolean): QcLinkResult<unknown> =>
    ok({
        dryRun: dry,
        summary: {},
        results: body.cases.map((c, i) => ({ sourceId: c.sourceId, outcome, ...(outcome === 'created' ? { id: `id-${i}`, key: dry ? null : `K-${i}` } : {}) })),
    });

interface Done {
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    adopted?: number;
    adoptionConflicts?: string[];
    sourceRepo: string;
    results: Array<{ sourceId: string; outcome: string; key?: string; reason?: string; changed?: string[] }>;
}
interface Preview {
    preview: true;
    wouldCreate: number;
    wouldUpdate: number;
    wouldAdopt?: number;
    next: string;
    results: Array<{ sourceId: string; outcome: string; note?: string }>;
}

beforeEach(() => {
    resetAdoptionMemo();
    configureSourceRepo('');
});

describe('[FR-6] AC-6.1..6.7 / NFR-1: the sync call on contract 2.24', () => {
    it('[FR-6] AC-6.1 / AC-6.2 / NFR-1: 200 new cases are previewed with QC-Link\'s dry run (2 requests), then written on confirmation (2 requests)', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });

        const preview = parse<Preview>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(200) }));

        expect(preview.preview).toBe(true);
        expect(preview.wouldCreate).toBe(200);
        expect(preview.next).toContain('confirmWrites: 200');
        expect(w.requests).toEqual([`GET ${CASES}`, `POST ${SYNC}`]);
        expect((w.fake.writes[0]?.body as Body).dryRun).toBe(true);

        w.requests.length = 0;
        w.fake.writes.length = 0;
        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(200), confirmWrites: 200 }));

        expect(done.created).toBe(200);
        expect(done.results[0]).toMatchObject({ sourceId: 'N-0', outcome: 'created', key: 'K-0' });
        expect(w.requests).toEqual([`POST ${SYNC}`, `POST ${SYNC}`]);
        expect(w.requests.length).toBeLessThanOrEqual(3);
        const real = w.fake.writes[1]?.body as Body;
        expect(real.dryRun).toBeUndefined();
        expect(real.sourceRepo).toBe('example-functional-cases');
        expect(real.cases).toHaveLength(200);
    });

    it('[FR-6] AC-6.2: confirmWrites that does not name the count leaves the batch unwritten', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });
        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(60) });
        w.fake.writes.length = 0;

        const again = parse<Preview>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(60), confirmWrites: 5 }));

        expect(again.preview).toBe(true);
        expect(w.fake.writes.every((x) => (x.body as Body).dryRun === true)).toBe(true);
    });

    it('[FR-6] AC-6.7 / NFR-1: an identical repeat of 200 is answered unchanged by one request, with no write call and no adoption read', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'unchanged', dry) });
        // the first call already ran the adoption read (it found nothing)
        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(200) });
        w.requests.length = 0;

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(200) }));

        expect(done.unchanged).toBe(200);
        expect(done.created + done.updated + done.failed).toBe(0);
        expect(w.requests).toEqual([`POST ${SYNC}`]);
    });

    it('[FR-6] AC-6.1 / NFR-1: 50 cases take the adoption read, the dry run and one write (3 requests); new cases get only the source label', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(50) }));

        expect(done.created).toBe(50);
        expect(w.requests).toEqual([`GET ${CASES}`, `POST ${SYNC}`, `POST ${SYNC}`]);
        expect((w.fake.writes[0]?.body as Body).dryRun).toBe(true);
        expect((w.fake.writes[1]?.body as Body).dryRun).toBeUndefined();
        expect((w.fake.writes[1]?.body as Body).cases[0]?.labels).toEqual(['source:N-0']);
    });

    it('[FR-6] AC-6.4: labels not named are omitted for existing cases (their labels are kept, a repeat is unchanged) and added only to cases the dry run found new', async () => {
        const w = wire({
            answer: (body, dry) =>
                ok({ dryRun: dry, summary: {}, results: body.cases.map((c, i) => ({ sourceId: c.sourceId, outcome: i === 0 ? 'created' : 'updated', changed: ['title'] })) }),
        });

        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3) });

        const dry = (w.fake.writes[0]?.body as Body).cases;
        const real = (w.fake.writes[1]?.body as Body).cases;
        expect(dry.every((c) => c.labels === undefined)).toBe(true);
        expect(real[0]?.labels).toEqual(['source:N-0']);
        expect(real[1]).not.toHaveProperty('labels');
        expect(real[2]).not.toHaveProperty('labels');
    });

    it('[FR-6] AC-6.4: a legacy case holding extra labels is not touched when none are named, and an identical repeat is unchanged without a write', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'unchanged', dry) });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2) }));

        expect(done.unchanged).toBe(2);
        expect(w.requests).toEqual([`GET ${CASES}`, `POST ${SYNC}`]);
        expect((w.fake.writes[0]?.body as Body).cases.some((c) => 'labels' in c)).toBe(false);
    });

    it('[FR-6] AC-6.4: named labels are authoritative, plus the source label, on every case', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'updated', dry) });

        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'T', labels: ['smoke'] }] });

        for (const call of w.fake.writes) expect((call.body as Body).cases[0]?.labels).toEqual(['smoke', 'source:A-1']);
    });

    it('[FR-6] AC-6.4: every case carries labels including source:<id>; requirements and customProperties pass through; folders are QC-Link\'s job', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });

        await syncTestCases.run(w.fake.client, {
            projectId: 'p1',
            cases: [{ sourceId: 'A-1', title: 'T', labels: ['smoke'], requirements: ['W131-R1'], customProperties: { Persona: 'Landlord' }, folderPath: ['Leases', 'Editor'], steps: [{ action: 'Open' }] }],
        });

        expect((w.fake.writes[0]?.body as Body).cases[0]).toEqual({
            sourceId: 'A-1',
            title: 'T',
            steps: [{ action: 'Open' }],
            labels: ['smoke', 'source:A-1'],
            folderPath: ['Leases', 'Editor'],
            customProperties: { Persona: 'Landlord' },
            requirementIds: ['W131-R1'],
        });
        expect(w.requests).not.toContain('GET /projects/p1/requirements');
    });

    it('[FR-6] AC-6.3: each outcome is returned per source ID with changed fields; a failure shows its code in words', async () => {
        const w = wire({
            answer: (body) =>
                ok({
                    dryRun: false,
                    summary: {},
                    results: [
                        { sourceId: body.cases[0]?.sourceId, outcome: 'created', key: 'K-1' },
                        { sourceId: body.cases[1]?.sourceId, outcome: 'updated', key: 'K-2', changed: ['title', 'labels'] },
                        { sourceId: body.cases[2]?.sourceId, outcome: 'failed', code: 'deleted_match', reason: 'deleted_match' },
                        { sourceId: body.cases[3]?.sourceId, outcome: 'failed', code: 'requirement_not_found', reason: "Requirement not found in this project: 'W-R9'" },
                    ],
                }),
        });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(4) }));

        expect([done.created, done.updated, done.unchanged, done.failed]).toEqual([1, 1, 0, 2]);
        expect(done.results[1]).toMatchObject({ outcome: 'updated', changed: ['title', 'labels'] });
        expect(done.results[2]?.reason).toBe('deleted_match: the source ID matches a case that was deleted; nothing was revived');
        expect(done.results[3]?.reason).toContain('requirement_not_found: a requirement named does not exist');
        expect(done.results[3]?.reason).toContain("W-R9");
    });

    it('[FR-6] AC-6.5 / NFR-3: a refusal is shown as received and sent once; a 500 carries no driver text from here', async () => {
        const a = wire({ answer: () => refused(429) });
        expect(refusalOf(await syncTestCases.run(a.fake.client, { projectId: 'p1', cases: newCases(3) })).reason).toBe('rate_limited');
        expect(a.requests.filter((r) => r.startsWith('POST'))).toHaveLength(1);

        const b = wire({ answer: () => ({ ok: false, failure: classifyFailure(500, 'relation "test_cases" does not exist') }) });
        const text = refusalOf(await syncTestCases.run(b.fake.client, { projectId: 'p1', cases: newCases(3) })).text;
        expect(text).toContain('Reason: server_error');
        expect(b.requests.filter((r) => r.startsWith('POST'))).toHaveLength(1);
    });

    it('[FR-6] AC-6.6: a source ID repeated within the batch is refused before any request', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });
        const text = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'A', title: 'x' }, { sourceId: 'A', title: 'y' }] })).text;
        expect(text).toContain('more than once');
        expect(w.requests).toEqual([]);
    });

    it('[FR-6] AC-6.1: 150 cases are accepted on 2.24 and refused above 100 on an older QC-Link, before any request', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'unchanged', dry) });
        const ok150 = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(150) }));
        expect(ok150.unchanged).toBe(150);

        const older = wire({ answer: (body, dry) => allAs(body, 'unchanged', dry), contract: '2.23' });
        const refusal = refusalOf(await syncTestCases.run(older.fake.client, { projectId: 'p1', cases: newCases(150) }));
        expect(refusal.reason).toBe('invalid_arguments');
        expect(refusal.text).toContain('at most 100');
        expect(older.requests).toEqual([]);
    });

    it('[FR-6] an answer without per-case results is refused, not read as success', async () => {
        const w = wire({ answer: () => ok({ dryRun: false }) });
        expect(refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2) })).reason).toBe('invalid_arguments');
    });

    it('[FR-6] QC_LINK_SOURCE_REPO is the repository sent and named in the answer', async () => {
        configureSourceRepo('other-repo');
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2) }));

        expect((w.fake.writes[0]?.body as Body).sourceRepo).toBe('other-repo');
        expect(done.sourceRepo).toBe('other-repo');
    });
});

describe('[FR-7] AC-7.1..7.7: the adoption pass', () => {
    const labelOnly = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
        id: `tc-${n}`,
        key: `K-${n}`,
        labels: [`source:A-${n}`],
        sourceId: null,
        sourceRepo: null,
        currentVersionNumber: 2,
        ...over,
    });
    const adoptedRow = (n: number): Record<string, unknown> => labelOnly(n, { sourceId: `A-${n}`, sourceRepo: 'example-functional-cases' });

    it('[FR-7] AC-7.1 / AC-7.2 / AC-7.3: label-only cases get their pair before the sync, the count is reported, and a second sync makes no adoption read', async () => {
        const w = wire({ reads: { [CASES]: ok({ data: [labelOnly(1), labelOnly(2), adoptedRow(3)], total: 3 }) }, answer: (body, dry) => allAs(body, 'unchanged', dry) });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3, 'A') }));

        expect(done.adopted).toBe(2);
        expect(w.requests).toEqual([`GET ${CASES}`, `PUT ${CASES}/tc-1`, `PUT ${CASES}/tc-2`, `POST ${SYNC}`]);
        expect(w.fake.writes[0]).toEqual({ method: 'PUT', path: `${CASES}/tc-1`, body: { sourceRepo: 'example-functional-cases', sourceId: 'A-1', expectedVersionNumber: 2 } });

        w.requests.length = 0;
        const second = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3, 'A') }));
        expect(second.adopted).toBe(0);
        expect(w.requests).toEqual([`POST ${SYNC}`]);
    });

    it('[FR-6] AC-6.4 / FR-7: an adopted legacy case keeps its extra labels: no labels are sent for it', async () => {
        const w = wire({
            reads: { [CASES]: ok({ data: [labelOnly(1, { labels: ['source:A-1', 'keepme'] })], total: 1 }) },
            answer: (body, dry) => allAs(body, 'updated', dry),
        });

        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'T' }] });

        const syncs = w.fake.writes.filter((x) => x.path === SYNC).map((x) => (x.body as Body).cases[0]);
        expect(syncs).toHaveLength(2);
        expect(syncs.every((c) => c !== undefined && !('labels' in c))).toBe(true);
    });

    it('[FR-7] AC-7.2: zero adopted is reported as zero', async () => {
        const w = wire({ answer: (body, dry) => allAs(body, 'created', dry) });
        expect(parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2) })).adopted).toBe(0);
    });

    it('[FR-7] AC-7.6: a preview reports how many would be adopted and writes nothing', async () => {
        const rows = Array.from({ length: 3 }, (_, i) => labelOnly(i));
        const w = wire({
            reads: { [CASES]: ok({ data: rows, total: 3 }) },
            // the label-only cases look new to a dry run until they are adopted
            answer: (body, dry) => allAs(body, 'created', dry),
        });
        const cases = [...newCases(3, 'A').map((c, i) => ({ ...c, sourceId: `A-${i}` })), ...newCases(57, 'N')];

        const preview = parse<Preview>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases }));

        expect(preview.preview).toBe(true);
        expect(preview.wouldAdopt).toBe(3);
        expect(preview.wouldCreate).toBe(57);
        expect(preview.results[0]?.note).toContain('given its source ID');
        expect(w.requests.some((r) => r.startsWith('PUT'))).toBe(false);
        expect(w.fake.writes.every((x) => (x.body as Body).dryRun === true)).toBe(true);
    });

    it('[FR-7] AC-7.6: once confirmed, the adoption is written, then the batch is compared again and written', async () => {
        const rows = [labelOnly(0)];
        const w = wire({ reads: { [CASES]: ok({ data: rows, total: 1 }) }, answer: (body, dry) => allAs(body, 'created', dry) });
        const cases = [{ sourceId: 'A-0', title: 'T0' }, ...newCases(60, 'N')];

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases, confirmWrites: 61 }));

        // answered with every case "created" by the fake, so the count matches the confirmation of 61
        expect(done.adopted).toBe(1);
        expect(w.requests.slice(0, 2)).toEqual([`GET ${CASES}`, `PUT ${CASES}/tc-0`]);
        expect(w.requests.filter((r) => r === `POST ${SYNC}`)).toHaveLength(2);
    });

    it('[FR-7] AC-7.4: when the cap is reached with cases unchecked, the sync is refused with instructions and nothing is synced', async () => {
        const page = ok({ data: Array.from({ length: 100 }, (_, i) => adoptedRow(i)), total: 5000 });
        const w = wire({ reads: { [CASES]: page }, answer: (body, dry) => allAs(body, 'created', dry) });

        const refusal = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3) }));

        expect(refusal.reason).toBe('invalid_arguments');
        expect(refusal.text).toContain('backend backfill');
        expect(w.requests.filter((r) => r === `GET ${CASES}`)).toHaveLength(20);
        expect(w.requests.some((r) => r.startsWith('POST') || r.startsWith('PUT'))).toBe(false);
    });

    it('[FR-7] AC-7.5: a label whose source ID another case already uses is reported by key and left alone; the pass goes on', async () => {
        const w = wire({
            reads: { [CASES]: ok({ data: [labelOnly(1), labelOnly(2)], total: 2 }) },
            answer: (body, dry) => allAs(body, 'unchanged', dry),
            puts: (path) => (path.endsWith('tc-1') ? { ok: false, failure: classifyFailure(409, 'dup', { code: 'SOURCE_ID_EXISTS' }) } : ok({})),
        });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2, 'A') }));

        expect(done.adopted).toBe(1);
        expect(done.adoptionConflicts).toEqual(['K-1']);
        expect(w.requests).toContain(`POST ${SYNC}`);
    });

    it('[FR-7] a refusal during adoption (a read-only role, the rate limit) stops everything and is shown as received', async () => {
        const w = wire({
            reads: { [CASES]: ok({ data: [labelOnly(1), labelOnly(2)], total: 2 }) },
            answer: (body, dry) => allAs(body, 'unchanged', dry),
            puts: () => refused(403),
        });

        const refusal = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2, 'A') }));

        expect(refusal.reason).toBe('refused');
        expect(w.requests.filter((r) => r.startsWith('PUT'))).toHaveLength(1);
        expect(w.requests.some((r) => r === `POST ${SYNC}`)).toBe(false);
    });

    it('[FR-7] a refused adoption read is shown as received', async () => {
        const w = wire({ reads: { [CASES]: refused(403) }, answer: (body, dry) => allAs(body, 'created', dry) });
        expect(refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(2) })).reason).toBe('refused');
    });

    it('[FR-7] AC-7.7: below 2.24 no adoption pass runs and the per-case path is used', async () => {
        const w = wire({ reads: { [CASES]: ok({ data: [], total: 0 }), '/projects/p1/test-folders': ok([]) }, answer: (body, dry) => allAs(body, 'created', dry), contract: '2.23' });
        w.fake.client.post = (async (path: string): Promise<QcLinkResult<unknown>> => {
            w.requests.push(`POST ${path}`);
            return ok({ id: 'tc-new', key: 'K-1' });
        }) as never;

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'T' }] }));

        expect(done.created).toBe(1);
        expect(w.requests).not.toContain(`POST ${SYNC}`);
        expect(w.requests.some((r) => r.startsWith('PUT'))).toBe(false);
    });
});


describe('[FR-1] [FR-2] [FR-3] (138): the adoption pass on contract 2.28 reads only the cases that need a source ID', () => {
    const labelOnly = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
        id: `tc-${n}`,
        key: `K-${n}`,
        labels: [`source:A-${n}`],
        sourceId: null,
        sourceRepo: null,
        currentVersionNumber: 2,
        ...over,
    });
    const adoptedRow = (n: number): Record<string, unknown> => labelOnly(n, { sourceId: `A-${n}`, sourceRepo: 'example-functional-cases' });

    it('[FR-1] AC-1.1 / AC-1.2 / NFR-1: an already-adopted project of any size takes one narrowed read, no adoption, and the sync proceeds in 3 requests', async () => {
        // QC-Link answers the narrowed read with nothing: the project's 4,900 cases all have a source ID
        const w = wire({ reads: { [CASES]: ok({ data: [], total: 0 }) }, answer: (body, dry) => allAs(body, 'created', dry), contract: '2.28' });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3) }));

        expect(done.adopted).toBe(0);
        expect(done.created).toBe(3);
        expect(w.queries[0]).toEqual({ labels: 'source:', hasSourceId: 'false', page: 1, limit: 100 });
        expect(w.requests).toEqual([`GET ${CASES}`, `POST ${SYNC}`, `POST ${SYNC}`]);
    });

    it('[FR-1] AC-1.3: label-only cases are adopted and reported exactly as before', async () => {
        const w = wire({ reads: { [CASES]: ok({ data: [labelOnly(1), labelOnly(2)], total: 2 }) }, answer: (body, dry) => allAs(body, 'unchanged', dry), contract: '2.28' });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3, 'A') }));

        expect(done.adopted).toBe(2);
        expect(w.fake.writes[0]).toEqual({ method: 'PUT', path: `${CASES}/tc-1`, body: { sourceRepo: 'example-functional-cases', sourceId: 'A-1', expectedVersionNumber: 2 } });
    });

    it('[FR-1] AC-1.4: a row that already has a source ID is never written, even if a server ignored the filter', async () => {
        const w = wire({ reads: { [CASES]: ok({ data: [adoptedRow(1), labelOnly(2), adoptedRow(3)], total: 3 }) }, answer: (body, dry) => allAs(body, 'unchanged', dry), contract: '2.28' });

        const done = parse<Done>(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3, 'A') }));

        expect(done.adopted).toBe(1);
        expect(w.requests.filter((r) => r.startsWith('PUT'))).toEqual([`PUT ${CASES}/tc-2`]);
    });

    it('[FR-2] AC-2.1: more than 2,000 label-only cases still refuses before any write, naming what it counts', async () => {
        const page = ok({ data: Array.from({ length: 100 }, (_, i) => labelOnly(i)), total: 5000 });
        const w = wire({ reads: { [CASES]: page }, answer: (body, dry) => allAs(body, 'created', dry), contract: '2.28' });

        const refusal = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3) }));

        expect(refusal.reason).toBe('invalid_arguments');
        expect(refusal.text).toContain('that have no source ID');
        expect(refusal.text).toContain('backend backfill');
        expect(w.requests.filter((r) => r === `GET ${CASES}`)).toHaveLength(20);
        expect(w.requests.some((r) => r.startsWith('POST') || r.startsWith('PUT'))).toBe(false);
    });

    it('[FR-2] AC-2.2 / FR-3 AC-3.1: on 2.24-2.27 no narrowed read is sent, and the refusal says contract 2.28 would lift the limit', async () => {
        const page = ok({ data: Array.from({ length: 100 }, (_, i) => adoptedRow(i)), total: 5000 });
        const w = wire({ reads: { [CASES]: page }, answer: (body, dry) => allAs(body, 'created', dry), contract: '2.27' });

        const refusal = refusalOf(await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: newCases(3) }));

        expect(w.queries.every((q) => q?.hasSourceId === undefined)).toBe(true);
        expect(refusal.text).toContain('more than 2000 cases labelled');
        expect(refusal.text).toContain('contract 2.28');
    });

    it('[FR-2] AC-2.3: below 2.24 no adoption pass runs', async () => {
        const w = wire({ reads: { [CASES]: ok({ data: [], total: 0 }), '/projects/p1/test-folders': ok([]) }, answer: (body, dry) => allAs(body, 'created', dry), contract: '2.23' });
        w.fake.client.post = (async (path: string): Promise<QcLinkResult<unknown>> => {
            w.requests.push(`POST ${path}`);
            return ok({ id: 'tc-new', key: 'K-1' });
        }) as never;

        await syncTestCases.run(w.fake.client, { projectId: 'p1', cases: [{ sourceId: 'A-1', title: 'T' }] });

        expect(w.queries.every((q) => q?.hasSourceId === undefined)).toBe(true);
        expect(w.requests.some((r) => r.startsWith('PUT'))).toBe(false);
    });
});
