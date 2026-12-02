import { describe, it, expect } from 'vitest';
import { getSharedSteps } from './sharedSteps.js';
import { MAX_RESPONSE_CHARS } from '../mappers/paging.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-1, NFR-2 (feature 135) — `get_shared_steps`, against `sharedStep.controller.ts`'s shapes: the list is a
 * bare array ordered by name (no total, no paging), one group is the summary plus `steps`, usage is
 * `{count, testCases}` paged at 100.
 */
const G1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const group = (id: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    name,
    description: null,
    stepCount: 3,
    usageCount: 12,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...extra,
});
const LIST = '/projects/p1/shared-steps';
const ONE = `${LIST}/${G1}`;

describe('FR-1: get_shared_steps lists, reads one and reads usage', () => {
    it('[FR-1] AC-1.1: with no id or name it lists the groups with step count and usage count', async () => {
        const { client } = fakeClient({ [LIST]: ok({ success: true, data: [group(G1, 'Log in as Property Owner', { description: 'The login flow' }), group('bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', 'Log out', { usageCount: 0 })] }) });

        const view = parse<{ groups: Array<Record<string, unknown>>; total: number; shown: number; truncated: boolean }>(await getSharedSteps.run(client, { projectId: 'p1' }));

        expect(view.total).toBe(2);
        expect(view.shown).toBe(2);
        expect(view.truncated).toBe(false);
        expect(view.groups[0]).toEqual({ id: G1, name: 'Log in as Property Owner', description: 'The login flow', stepCount: 3, usageCount: 12 });
        expect(view.groups[1]).not.toHaveProperty('description');
    });

    it('[NFR-2] AC-1.1: 500 groups answer 200 rows, say the list was cut, and stay under the response bound', async () => {
        const rows = Array.from({ length: 500 }, (_, i) => group(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Shared step group ${String(i).padStart(3, '0')}`));
        const { client } = fakeClient({ [LIST]: ok({ data: rows }) });

        const text = (await getSharedSteps.run(client, { projectId: 'p1' })) as string;
        const view = JSON.parse(text) as { groups: unknown[]; total: number; shown: number; truncated: boolean; note: string };

        expect(view.groups).toHaveLength(200);
        expect(view.total).toBe(500);
        expect(view.shown).toBe(200);
        expect(view.truncated).toBe(true);
        expect(view.note).toBe('500 groups in all; the first 200 are shown. Ask for one by name.');
        expect(text.length).toBeLessThan(MAX_RESPONSE_CHARS);
    });

    it('[FR-1] AC-1.1: an empty library is an explicit empty list, not a refusal', async () => {
        const { client } = fakeClient({ [LIST]: ok({ data: [] }) });
        const view = parse<{ groups: unknown[]; total: number }>(await getSharedSteps.run(client, { projectId: 'p1' }));
        expect(view).toMatchObject({ groups: [], total: 0 });
    });

    it('[FR-1] AC-1.2: a group is read by its exact name and returns its steps in order', async () => {
        const { client } = fakeClient({
            [LIST]: ok({ data: [group(G1, 'Log in as Property Owner')] }),
            [ONE]: ok({ data: { ...group(G1, 'Log in as Property Owner'), steps: [{ ordinal: 2, action: 'Submit', testData: null, expectedResult: 'Dashboard' }, { ordinal: 1, action: 'Open login', testData: 'u/p', expectedResult: null }] } }),
        });

        const view = parse<{ group: { name: string; steps: Array<Record<string, unknown>> } }>(await getSharedSteps.run(client, { projectId: 'p1', name: 'Log in as Property Owner' }));

        expect(view.group.name).toBe('Log in as Property Owner');
        expect(view.group.steps).toEqual([
            { position: 1, action: 'Open login', testData: 'u/p', expectedResult: '' },
            { position: 2, action: 'Submit', testData: '', expectedResult: 'Dashboard' },
        ]);
    });

    it('[FR-1] AC-1.2: a group is read by id without listing the library', async () => {
        const { client, calls } = fakeClient({ [ONE]: ok({ data: { ...group(G1, 'Log in'), steps: [{ ordinal: 1, action: 'Open' }] } }) });

        parse(await getSharedSteps.run(client, { projectId: 'p1', id: G1 }));

        expect(calls.map((c) => c.path)).toEqual([ONE]);
    });

    it('[NFR-2] a group of 100 steps reads in under 25 KB', async () => {
        const steps = Array.from({ length: 100 }, (_, i) => ({ ordinal: i + 1, action: `Click control number ${i + 1}`, testData: `value ${i + 1}`, expectedResult: `Control ${i + 1} responds` }));
        const { client } = fakeClient({ [ONE]: ok({ data: { ...group(G1, 'Big group', { stepCount: 100 }), steps } }) });

        const text = (await getSharedSteps.run(client, { projectId: 'p1', id: G1 })) as string;

        expect(JSON.parse(text).group.steps).toHaveLength(100);
        expect(text.length).toBeLessThan(25_000);
    });

    it('[FR-1] AC-1.3: an unknown name is not_found, names the nearest groups, and is not an empty result', async () => {
        const { client } = fakeClient({ [LIST]: ok({ data: [group(G1, 'Log in as Property Owner')] }) });

        const refusal = refusalOf(await getSharedSteps.run(client, { projectId: 'p1', name: 'Log in as Property Owne' }));

        expect(refusal.reason).toBe('not_found');
        expect(refusal.text).toContain('No live shared step group named "Log in as Property Owne" in this project.');
        expect(refusal.text).toContain('Nearest: Log in as Property Owner');
    });

    it('[FR-1] AC-1.3: another company\'s project answers QC-Link\'s 404 as not_found, not as a permission error', async () => {
        const { client } = fakeClient({ [LIST]: refused(404) });
        expect(refusalOf(await getSharedSteps.run(client, { projectId: 'p1' })).reason).toBe('not_found');
    });

    it('[FR-1] a 403 is shown as a refusal, not an empty library', async () => {
        const { client } = fakeClient({ [LIST]: refused(403) });
        const r = refusalOf(await getSharedSteps.run(client, { projectId: 'p1' }));
        expect(r.reason).toBe('refused');
        expect(r.text).toContain('not an empty result');
    });

    it('[FR-1] AC-1.4: usage lists the cases a page at a time with QC-Link\'s count, so a partial page is never presented as complete', async () => {
        const { client, calls } = fakeClient({
            [`${ONE}/usage`]: ok({ data: { count: 230, testCases: [{ id: 't1', key: 'K-1', title: 'First', status: 'ready' }] } }),
            [ONE]: ok({ data: { ...group(G1, 'Log in'), steps: [] } }),
        });

        const view = parse<{ group: { id: string; name: string }; usageCount: number; page: number; pageSize: number; cases: unknown[]; hasMore: boolean }>(
            await getSharedSteps.run(client, { projectId: 'p1', id: G1, usage: true, page: 2 })
        );

        expect(view).toMatchObject({ group: { id: G1, name: 'Log in' }, usageCount: 230, page: 2, pageSize: 100, hasMore: true });
        expect(view.cases).toEqual([{ key: 'K-1', title: 'First', status: 'ready' }]);
        expect(calls.find((c) => c.path.endsWith('/usage'))?.query).toEqual({ page: 2, limit: 100 });
    });

    it('[FR-1] usage on the last page says there is no more', async () => {
        const { client } = fakeClient({
            [`${ONE}/usage`]: ok({ data: { count: 1, testCases: [{ id: 't1', key: 'K-1', title: 'First', status: 'ready' }] } }),
            [ONE]: ok({ data: { ...group(G1, 'Log in'), steps: [] } }),
        });
        expect(parse<{ hasMore: boolean }>(await getSharedSteps.run(client, { projectId: 'p1', id: G1, usage: true })).hasMore).toBe(false);
    });
});

describe('FR-1: get_shared_steps validates its arguments before any request', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
        ['id and name together', { projectId: 'p1', id: G1, name: 'x' }],
        ['usage without id or name', { projectId: 'p1', usage: true }],
        ['page without usage', { projectId: 'p1', id: G1, page: 2 }],
        ['an id that is not a UUID', { projectId: 'p1', id: 'not-a-uuid' }],
    ];
    it.each(cases)('[FR-1] AC-1.5: %s is invalid_arguments and nothing is requested', async (_label, args) => {
        const { client, calls } = fakeClient({});
        expect(refusalOf(await getSharedSteps.run(client, args as { projectId: string })).reason).toBe('invalid_arguments');
        expect(calls).toEqual([]);
    });

    it('[FR-1] the schema bounds name and page and rejects a wrong-typed value', () => {
        expect(getSharedSteps.schema.safeParse({ projectId: 'p1', name: 'x'.repeat(256) }).success).toBe(false);
        expect(getSharedSteps.schema.safeParse({ projectId: 'p1', id: G1, usage: true, page: 0 }).success).toBe(false);
        expect(getSharedSteps.schema.safeParse({ projectId: 'p1', id: G1, usage: true, page: 1001 }).success).toBe(false);
        expect(getSharedSteps.schema.safeParse({ projectId: 'p1', usage: 'yes' }).success).toBe(false);
    });
});

describe('FR-1: get_shared_steps is a read tool', () => {
    it('[FR-1] AC-1.5: it works with a client that can only read', async () => {
        // fakeClient has `get` and nothing else, as a read-only token's client does.
        const { client } = fakeClient({ [LIST]: ok({ data: [] }) });
        expect(typeof (await getSharedSteps.run(client, { projectId: 'p1' }))).toBe('string');
    });
});
