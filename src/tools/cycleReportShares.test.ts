import { describe, it, expect, vi } from 'vitest';
import { createCycleReportShare, listCycleReportShares } from './cycleReportShares.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { classifyFailure, unavailable, malformedResponse } from '../client/errors.js';

/** Feature 151 — against the shapes backend 151 sends: `{success, data:{share, token}}` on create, `{data:{sharingEnabled, shares}}` on list. */
const PATH = '/projects/p1/test-cycles/cy-1/report-shares';
const POST = `POST ${PATH}`;
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO12'; // 43 characters
const WEB = 'https://qc.example.com';

const shareRow = (include: Record<string, boolean> = {}): Record<string, unknown> => ({
    id: 'sh-1',
    status: 'active',
    expiresAt: '2027-01-17T00:00:00.000Z',
    createdAt: '2026-12-18T00:00:00.000Z',
    tokenLast4: TOKEN.slice(-4),
    include: { failureMessages: false, notes: false, people: false, buildDetails: false, ...include },
});
const created = (include: Record<string, boolean> = {}): ReturnType<typeof ok> => ok({ success: true, data: { share: shareRow(include), token: TOKEN } });

const withWeb = <T extends object>(client: T): T => Object.assign(client, { webOrigin: WEB });

interface Created {
    created: boolean;
    link?: string;
    linkSecret?: string;
    note?: string;
    expiresAt: string;
    visibility: string;
    reminder: string;
    share: { id: string; tokenLast4: string };
}

describe('FR-1: create_cycle_report_share', () => {
    it('[FR-1] AC-1.1 / AC-1.4: with only project and cycle, nothing extra is requested and the full address is returned', async () => {
        const { client, writes } = fakeWriteClient({}, { [POST]: created() }, '2.51');
        withWeb(client);

        const view = parse<Created>(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(writes).toHaveLength(1);
        expect(writes[0]?.body).toEqual({});
        expect(view.link).toBe(`${WEB}/shared/cycle-report#${TOKEN}`);
        expect(view.visibility).toContain('hidden');
        expect(view.expiresAt).toBe('2027-01-17T00:00:00.000Z');
    });

    it('[FR-1] AC-1.2: expiry and chosen visibility are sent as given and the answer echoes what QC-Link recorded', async () => {
        const { client, writes } = fakeWriteClient({}, { [POST]: created({ failureMessages: true, notes: true }) }, '2.51');
        withWeb(client);

        const view = parse<Created>(
            await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1', expiresInDays: 7, include: { failureMessages: true, notes: true } })
        );

        expect(writes[0]?.body).toEqual({ expiresInDays: 7, include: { failureMessages: true, notes: true } });
        expect(view.visibility).toContain('failureMessages');
        expect((view as unknown as { include: unknown }).include).toEqual({ failureMessages: true, notes: true, people: false, buildDetails: false });
    });

    it('[FR-1] AC-1.3: an expiry outside 1 to 90 or not whole is refused at the boundary', () => {
        for (const bad of [0, 91, -1, 1.5]) {
            expect(createCycleReportShare.schema.safeParse({ projectId: 'p', cycleId: 'c', expiresInDays: bad }).success).toBe(false);
        }
        for (const good of [1, 30, 90]) {
            expect(createCycleReportShare.schema.safeParse({ projectId: 'p', cycleId: 'c', expiresInDays: good }).success).toBe(true);
        }
        expect(createCycleReportShare.schema.safeParse({ projectId: 'p', cycleId: 'c', include: { secrets: true } }).success).toBe(false);
    });

    it('[FR-1] AC-1.4: when the web address is not known the answer gives the secret and how to build the address', async () => {
        const { client } = fakeWriteClient({}, { [POST]: created() }, '2.51');
        Object.assign(client, { webOrigin: undefined });

        const view = parse<Created>(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.link).toBeUndefined();
        expect(view.linkSecret).toBe(TOKEN);
        expect(view.note).toContain('/shared/cycle-report#');
    });

    it('[FR-1] AC-1.5: the answer reminds that anyone holding the link can read it and that it is shown once', async () => {
        const { client } = fakeWriteClient({}, { [POST]: created() }, '2.51');
        withWeb(client);

        const view = parse<Created>(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.reminder).toMatch(/anyone who holds this link/i);
        expect(view.reminder).toMatch(/cannot show the address again/i);
    });

    it('[FR-1] AC-1.6 / NFR-2: each call is one request and makes its own link (no de-duplication, no retry)', async () => {
        const { client, writes } = fakeWriteClient({}, { [POST]: created() }, '2.51');
        withWeb(client);

        await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' });
        await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' });

        expect(writes).toHaveLength(2);
    });

    it('[FR-1] an answer without a usable secret is reported, and says to check before retrying', async () => {
        const { client } = fakeWriteClient({}, { [POST]: ok({ success: true, data: { share: shareRow() } }) }, '2.51');

        const refusal = refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(refusal.reason).toBe('unexpected_answer');
        expect(refusal.text).toContain('list_cycle_report_shares');
    });
});

describe('FR-2: refusals', () => {
    it('[FR-2] AC-2.3: below contract 2.51 the call is refused naming 2.51 and nothing is sent', async () => {
        const { client, writes } = fakeWriteClient({}, {}, '2.50');

        const refusal = refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(refusal.reason).toBe('unsupported');
        expect(refusal.text).toContain('2.51');
        expect(writes).toHaveLength(0);
    });

    it('[FR-2] AC-2.1: PUBLIC_REPORTS_DISABLED says a Company Admin must turn it on', () => {
        const failure = classifyFailure(403, 'Public cycle reports are turned off for this company.', { code: 'PUBLIC_REPORTS_DISABLED' });
        expect(failure.code).toBe('PUBLIC_REPORTS_DISABLED');
        expect(failure.message).toMatch(/Company Admin/);
        expect(failure.message).toMatch(/No link was created/);
    });

    it('[FR-2] AC-2.2: SHARE_LIMIT_REACHED is said in words, and a 429 is passed on without a retry', async () => {
        const limit = classifyFailure(409, undefined, { code: 'SHARE_LIMIT_REACHED' });
        expect(limit.code).toBe('SHARE_LIMIT_REACHED');
        expect(limit.message).toMatch(/20/);

        const { client, writes } = fakeWriteClient({}, { [POST]: refused(429, 'slow down') }, '2.51');
        const refusal = refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(refusal.reason).toBe('rate_limited');
        expect(writes).toHaveLength(1);
    });

    it('[NFR-1] no refusal contains a token', async () => {
        const { client } = fakeWriteClient({}, { [POST]: refused(403, 'nope') }, '2.51');
        const refusal = refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(refusal.text).not.toContain(TOKEN);
    });
});

describe('FR-3: list_cycle_report_shares', () => {
    const listed = (enabled: boolean): ReturnType<typeof ok> =>
        ok({
            success: true,
            data: {
                sharingEnabled: enabled,
                shares: [
                    {
                        ...shareRow({ notes: true }),
                        createdBy: { id: 'u1', name: 'Ada' },
                        viewCount: 3,
                        lastViewedAt: '2026-12-19T10:00:00.000Z',
                        revokedAt: null,
                        // fields that must never come through, even if a server one day sent them:
                        token: TOKEN,
                        tokenHash: 'f'.repeat(64),
                        snapshot: { secretRows: 1 },
                    },
                ],
            },
        });

    it('[FR-3] AC-3.1 / AC-3.3: each link is listed with its state and counts, and no secret, hash or snapshot comes through', async () => {
        const { client } = fakeClient({ [PATH]: listed(true) }, '2.51');

        const out = await listCycleReportShares.run(client, { projectId: 'p1', cycleId: 'cy-1' });
        const view = parse<{ count: number; shares: { status: string; viewCount: number; tokenLast4: string; shows: string }[] }>(out);

        expect(view.count).toBe(1);
        expect(view.shares[0]).toMatchObject({ status: 'active', viewCount: 3, tokenLast4: TOKEN.slice(-4) });
        expect(view.shares[0]?.shows).toContain('notes');
        expect(out as string).not.toContain(TOKEN);
        expect(out as string).not.toContain('tokenHash');
        expect(out as string).not.toContain('secretRows');
    });

    it('[FR-3] AC-3.2: when sharing is off the links are still listed and the answer says so', async () => {
        const { client } = fakeClient({ [PATH]: listed(false) }, '2.51');

        const view = parse<{ sharingEnabled: boolean; count: number; note: string }>(await listCycleReportShares.run(client, { projectId: 'p1', cycleId: 'cy-1' }));

        expect(view.sharingEnabled).toBe(false);
        expect(view.count).toBe(1);
        expect(view.note).toMatch(/Company Admin/);
    });

    it('[FR-3] AC-3.4 / NFR-2: below 2.51 it is refused naming 2.51 and one request is made when supported', async () => {
        const old = fakeClient({}, '2.50');
        const refusal = refusalOf(await listCycleReportShares.run(old.client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(refusal.text).toContain('2.51');
        expect(old.calls).toHaveLength(0);

        const now = fakeClient({ [PATH]: listed(true) }, '2.51');
        await listCycleReportShares.run(now.client, { projectId: 'p1', cycleId: 'cy-1' });
        expect(now.calls).toHaveLength(1);
    });
});

describe('registries and the real client (review fixes)', () => {
    it('[FR-3] AC-3.5: the list tool is a read tool and the create tool is write-only', async () => {
        const { TOOL_REGISTRY } = await import('./registry.js');
        const { WRITE_TOOL_REGISTRY } = await import('./writeRegistry.js');
        expect(TOOL_REGISTRY.map((t) => t.name)).toContain('list_cycle_report_shares');
        expect(TOOL_REGISTRY.map((t) => t.name)).not.toContain('create_cycle_report_share');
        expect(WRITE_TOOL_REGISTRY.map((t) => t.name)).toContain('create_cycle_report_share');
    });

    it('[FR-2] AC-2.4 / AC-2.5: the ids are encoded into the path so a stray character cannot change the route', async () => {
        const { client, writes } = fakeWriteClient({}, { 'POST /projects/p%231/test-cycles/c%3Fx/report-shares': created() }, '2.51');
        withWeb(client);
        await createCycleReportShare.run(client, { projectId: 'p#1', cycleId: 'c?x' });
        expect(writes[0]?.path).toBe('/projects/p%231/test-cycles/c%3Fx/report-shares');
    });

    it('[FR-2] AC-2.1 / AC-2.2 / AC-2.4 / AC-2.5 / NFR-2: through the real write client, the codes are worded and a 429 is sent once', async () => {
        const { QcLinkWriteClient } = await import('../client/QcLinkWriteClient.js');
        const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
            new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
        const build = (response: Response): { client: InstanceType<typeof QcLinkWriteClient>; fetcher: ReturnType<typeof vi.fn> } => {
            const fetcher = vi.fn().mockResolvedValue(response);
            vi.stubGlobal('fetch', fetcher);
            const client = new QcLinkWriteClient({ apiUrl: 'http://qc.local/api/v1', token: 'qclp_secret_value' }, '2.51', {
                facts: { permission: 'read_write' },
                sleep: vi.fn().mockResolvedValue(undefined),
            });
            return { client, fetcher };
        };
        const args = { projectId: 'p1', cycleId: 'cy-1' };
        try {
            const disabled = refusalOf(await createCycleReportShare.run(build(json(403, { code: 'PUBLIC_REPORTS_DISABLED', message: 'off' })).client, args));
            expect(disabled.text).toMatch(/Company Admin/);

            const limit = refusalOf(await createCycleReportShare.run(build(json(409, { code: 'SHARE_LIMIT_REACHED', message: 'full' })).client, args));
            expect(limit.text).toMatch(/20/);

            const tooLow = refusalOf(await createCycleReportShare.run(build(json(403, { code: 'FORBIDDEN', message: 'no' })).client, args));
            expect(tooLow.reason).toBe('refused');

            const missing = refusalOf(await createCycleReportShare.run(build(json(404, { message: 'none' })).client, args));
            expect(missing.reason).toBe('not_found');

            const limited = build(json(429, { message: 'slow' }, { 'retry-after': '3600' }));
            const refusal = refusalOf(await createCycleReportShare.run(limited.client, args));
            expect(refusal.reason).toBe('rate_limited');
            expect(limited.fetcher).toHaveBeenCalledTimes(1);
            expect(refusal.text).not.toContain(TOKEN);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('review fixes: functional cases FC-SHARE-9, 11, 15, 16, 22, 25, 38 to 41', () => {
    const distinct = (n: number): ReturnType<typeof ok> => ok({ success: true, data: { share: shareRow(), token: `${String(n).padStart(2, '0')}${TOKEN.slice(2)}` } });

    it('[FC-SHARE-11] AC-1.6: two creates return two different secrets', async () => {
        const { client } = fakeWriteClient({}, { [POST]: (_b, n) => distinct(n) as never }, '2.51');
        withWeb(client);
        const a = parse<Created>(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
        const b = parse<Created>(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(a.link).not.toBe(b.link);
    });

    it('[FC-SHARE-22] AC-2.5: a slash and a space in an id are encoded too', async () => {
        const { client, writes } = fakeWriteClient({}, { 'POST /projects/a%2Fb/test-cycles/c%20d/report-shares': created() }, '2.51');
        withWeb(client);
        await createCycleReportShare.run(client, { projectId: 'a/b', cycleId: 'c d' });
        expect(writes[0]?.path).toBe('/projects/a%2Fb/test-cycles/c%20d/report-shares');
    });

    it('[FC-SHARE-16] AC-2.2: a 429 carrying a wait is worded with the wait, and the cap says no link was made', () => {
        expect(classifyFailure(429, undefined, { retryAfterSeconds: 3600 }).message).toMatch(/3600 seconds/);
        expect(classifyFailure(409, undefined, { code: 'SHARE_LIMIT_REACHED' }).message).toMatch(/No link was created/);
    });

    it('[FC-SHARE-25] AC-3.1: every field of a link row comes through', async () => {
        const row = { ...shareRow({ people: true }), createdBy: { id: 'u1', name: 'Ada' }, viewCount: 2, lastViewedAt: '2026-12-19T10:00:00.000Z', revokedAt: '2026-12-20T00:00:00.000Z', status: 'revoked' };
        const { client } = fakeClient({ [PATH]: ok({ success: true, data: { sharingEnabled: true, shares: [row] } }) }, '2.51');
        const view = parse<{ shares: Record<string, unknown>[] }>(await listCycleReportShares.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(view.shares[0]).toMatchObject({ id: 'sh-1', status: 'revoked', createdBy: 'Ada', createdAt: '2026-12-18T00:00:00.000Z', expiresAt: '2027-01-17T00:00:00.000Z', revokedAt: '2026-12-20T00:00:00.000Z', lastViewedAt: '2026-12-19T10:00:00.000Z', viewCount: 2 });
        expect(String(view.shares[0]?.shows)).toContain('people');
    });

    it('[FC-SHARE-38] AC-2.6: a 5xx, an unreachable QC-Link and an unreadable answer each say a link may exist; a refusal does not', async () => {
        const failure = (kind: 'server_error' | 'unavailable' | 'malformed_response' | 'refused'): ReturnType<typeof refused> =>
            ({ ok: false, failure: kind === 'server_error' ? classifyFailure(500) : kind === 'unavailable' ? unavailable('http://qc.local/api/v1', 'reset') : kind === 'malformed_response' ? malformedResponse('JSON') : classifyFailure(403) }) as never;
        for (const kind of ['server_error', 'unavailable', 'malformed_response'] as const) {
            const { client, writes } = fakeWriteClient({}, { [POST]: failure(kind) }, '2.51');
            const refusal = refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' }));
            expect(refusal.text, kind).toContain('list_cycle_report_shares');
            expect(refusal.text, kind).not.toContain('try again later');
            expect(refusal.text, kind).not.toContain(TOKEN);
            expect(writes, kind).toHaveLength(1);
        }
        const detailed = fakeWriteClient({}, { [POST]: ({ ok: false, failure: classifyFailure(502, 'upstream boom') }) as never }, '2.51');
        const kept = refusalOf(await createCycleReportShare.run(detailed.client, { projectId: 'p1', cycleId: 'cy-1' }));
        expect(kept.text).toContain('upstream boom');
        expect(kept.text).toContain('server error');
        const { client } = fakeWriteClient({}, { [POST]: failure('refused') }, '2.51');
        expect(refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' })).text).not.toContain('may have been created');
    });

    it('[FC-SHARE-39] AC-2.5: a 400 and a 401 are passed on by name', async () => {
        for (const [status, kind] of [[400, 'invalid_request'], [401, 'unauthenticated']] as const) {
            const { client } = fakeWriteClient({}, { [POST]: refused(status, 'bad') }, '2.51');
            expect(refusalOf(await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1' })).reason).toBe(kind);
        }
    });

    it('[FC-SHARE-40] AC-1.2: an empty include sends no include', async () => {
        const { client, writes } = fakeWriteClient({}, { [POST]: created() }, '2.51');
        withWeb(client);
        await createCycleReportShare.run(client, { projectId: 'p1', cycleId: 'cy-1', include: {} });
        expect(writes[0]?.body).toEqual({});
    });

    it('[FC-SHARE-41] AC-3.1: a list for another company\'s project is a not-found, never an empty list', async () => {
        const { client } = fakeClient({ [PATH]: refused(404) }, '2.51');
        expect(refusalOf(await listCycleReportShares.run(client, { projectId: 'p1', cycleId: 'cy-1' })).reason).toBe('not_found');
    });

    it('[FC-SHARE-42] §2 / SC-3: there is no revoke or opt-in tool in either registry and no new delete', async () => {
        const { TOOL_REGISTRY } = await import('./registry.js');
        const { WRITE_TOOL_REGISTRY } = await import('./writeRegistry.js');
        const names = [...TOOL_REGISTRY, ...WRITE_TOOL_REGISTRY].map((t) => t.name);
        expect(names.filter((n) => /report_share|report-share|sharing/.test(n)).sort()).toEqual(['create_cycle_report_share', 'list_cycle_report_shares']);
    });
});
