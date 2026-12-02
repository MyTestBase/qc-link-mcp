import { describe, it, expect } from 'vitest';
import {
    GROUP_LIST_BOUND,
    expandSent,
    hasReferences,
    isUuid,
    loadGroups,
    nearestNames,
    readGroup,
    readUsage,
    resolveGroupRef,
    resolveReferences,
    toGroupSummary,
    type GroupSummary,
} from './sharedStepSupport.js';
import { fakeClient, ok, refused } from '../../tests/support/fakeClient.js';
import { isRefusal } from './types.js';

/**
 * FR-1, FR-5, FR-6, NFR-2 (feature 135) — the support module under the group tools and the case tools.
 * Shapes mirror `sharedStep.service.ts`: the list is a bare array ordered by name, one group carries `steps`
 * with `ordinal`, usage is `{count, testCases}`.
 */
const G_LOGIN = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const G_LOGOUT = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const group = (id: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    name,
    description: null,
    stepCount: 2,
    usageCount: 0,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...extra,
});
const summaries = (): GroupSummary[] => [group(G_LOGIN, 'Log in as Property Owner'), group(G_LOGOUT, 'Log out')].flatMap((g) => toGroupSummary(g) ?? []);

describe('FR-1: loading the library is bounded and says when it cuts', () => {
    it('[FR-1] NFR-2: 500 groups are all known for resolution but only the first 200 are shown, and truncated is true', async () => {
        const rows = Array.from({ length: 500 }, (_, i) => group(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Group ${String(i).padStart(3, '0')}`));
        const { client } = fakeClient({ '/projects/p1/shared-steps': ok({ success: true, data: rows }) });

        const loaded = await loadGroups(client, 'p1');

        expect(loaded.ok).toBe(true);
        if (loaded.ok) {
            expect(loaded.library.total).toBe(500);
            expect(loaded.library.all).toHaveLength(500);
            expect(loaded.library.shown).toHaveLength(GROUP_LIST_BOUND);
            expect(loaded.library.truncated).toBe(true);
        }
    });

    it('[FR-1] AC-1.4: a refused list is a refusal, never an empty library', async () => {
        const { client } = fakeClient({ '/projects/p1/shared-steps': refused(404) });

        const loaded = await loadGroups(client, 'p1');

        expect(loaded.ok).toBe(false);
        if (!loaded.ok) {
            expect(isRefusal(loaded.output)).toBe(true);
            expect(loaded.reason).toContain('not_found');
        }
    });

    it('[FR-1] a row with no id or name is dropped, not turned into a blank group', () => {
        expect(toGroupSummary({ name: 'x' })).toBeUndefined();
        expect(toGroupSummary({ id: G_LOGIN })).toBeUndefined();
    });
});

describe('FR-1: resolving a name or an id', () => {
    it('[FR-1] AC-1.2: a name is matched exactly and case-sensitively', () => {
        const all = summaries();
        expect(resolveGroupRef(all, 'Log out').ok).toBe(true);
        expect(resolveGroupRef(all, 'log out').ok).toBe(false);
        expect(resolveGroupRef(all, ' Log out').ok).toBe(false);
    });

    it('[FR-1] a UUID-shaped value is tried as an id first', () => {
        const found = resolveGroupRef(summaries(), G_LOGOUT);
        expect(found.ok && found.group.name).toBe('Log out');
    });

    it('[FR-1] AC-1.3: no match names the nearest groups: substring first, then small edit distance', () => {
        const all = summaries();
        expect(nearestNames(all, 'log')).toEqual(['Log in as Property Owner', 'Log out']);
        expect(nearestNames(all, 'Log ot')).toEqual(['Log out']);
        expect(nearestNames(all, 'zzzzzzzz')).toEqual([]);
        // [FR-1] AC-1.4: a longer variant of an existing name still finds it; a very short name is not a match for everything.
        expect(nearestNames(all, 'Log in as Property Owner v2')).toEqual(['Log in as Property Owner']);
        expect(nearestNames([{ ...all[0]!, name: 'Lo' }], 'Login as someone else')).toEqual([]);
        const missing = resolveGroupRef(all, 'Log ot');
        expect(!missing.ok && isRefusal(missing.output) && missing.output.text).toContain('Nearest: Log out');
    });

    it('[FR-1] at most five nearest names are offered', () => {
        const many = Array.from({ length: 12 }, (_, i) => toGroupSummary(group(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Login ${i}`))).flatMap((g) => (g ? [g] : []));
        expect(nearestNames(many, 'login')).toHaveLength(5);
    });

    it('[FR-5] isUuid accepts only the 8-4-4-4-12 hex shape', () => {
        expect(isUuid(G_LOGIN)).toBe(true);
        expect(isUuid('Log out')).toBe(false);
        expect(isUuid(`${G_LOGIN},${G_LOGOUT}`)).toBe(false);
    });
});

describe('FR-1, FR-6: reading one group and its usage', () => {
    it('[FR-1] a group is read with its steps sorted by ordinal', async () => {
        const { client } = fakeClient({
            [`/projects/p1/shared-steps/${G_LOGIN}`]: ok({
                data: {
                    ...group(G_LOGIN, 'Log in as Property Owner'),
                    steps: [
                        { id: 's2', ordinal: 2, action: 'Submit', testData: null, expectedResult: 'Dashboard' },
                        { id: 's1', ordinal: 1, action: 'Open login', testData: 'u/p', expectedResult: null },
                    ],
                },
            }),
        });

        const read = await readGroup(client, 'p1', G_LOGIN);

        expect(read.ok && read.group.steps.map((s) => s.action)).toEqual(['Open login', 'Submit']);
        expect(read.ok && read.group.steps[1]?.expectedResult).toBe('Dashboard');
    });

    it('[FR-1] usage carries QC-Link\'s own count beside one page of cases', async () => {
        const { client, calls } = fakeClient({
            [`/projects/p1/shared-steps/${G_LOGIN}/usage`]: ok({ data: { count: 130, testCases: [{ id: 't1', key: 'K-1', title: 'A', status: 'ready' }] } }),
        });

        const usage = await readUsage(client, 'p1', G_LOGIN, 2, 10);

        expect(usage.ok && usage.usage.count).toBe(130);
        expect(usage.ok && usage.usage.cases).toHaveLength(1);
        expect(calls[0]?.query).toEqual({ page: 2, limit: 10 });
    });

    it('[FR-1] a refused usage read is a refusal', async () => {
        const { client } = fakeClient({ [`/projects/p1/shared-steps/${G_LOGIN}/usage`]: refused(403) });
        const usage = await readUsage(client, 'p1', G_LOGIN);
        expect(usage.ok).toBe(false);
    });
});

describe('FR-5: references in a step list', () => {
    it('[FR-5] AC-5.1: a reference becomes {sharedStepGroupId} in the same position, mixed with inline steps', () => {
        const resolved = resolveReferences([{ action: 'Open app' }, { sharedStep: 'Log out' }, { sharedStep: G_LOGIN }], summaries());

        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
            expect(resolved.sent).toEqual([{ action: 'Open app' }, { sharedStepGroupId: G_LOGOUT }, { sharedStepGroupId: G_LOGIN }]);
            expect(resolved.references).toEqual([
                { position: 2, name: 'Log out', id: G_LOGOUT },
                { position: 3, name: 'Log in as Property Owner', id: G_LOGIN },
            ]);
        }
    });

    it('[FR-5] AC-5.2: an unresolved name refuses naming the step and the nearest groups, and says nothing was created', () => {
        const resolved = resolveReferences([{ action: 'a' }, { sharedStep: 'Log ot' }], summaries());

        expect(resolved.ok).toBe(false);
        if (!resolved.ok && isRefusal(resolved.output)) {
            expect(resolved.output.text).toContain('Shared step "Log ot" does not exist in this project (steps[1])');
            expect(resolved.output.text).toContain('Nearest: Log out');
            expect(resolved.output.text).toContain('Nothing was created');
        }
    });

    it('[FR-5] AC-5.3: a step with both an inline field and sharedStep is refused naming the step', () => {
        const resolved = resolveReferences([{ action: 'x', sharedStep: 'Log out' }], summaries());
        expect(!resolved.ok && isRefusal(resolved.output) && resolved.output.text).toContain('steps[0]: give either action (an inline step) or sharedStep (a shared step group), not both');
    });

    it('[FR-5] a step with neither is refused', () => {
        expect(resolveReferences([{}], summaries()).ok).toBe(false);
    });

    it('[FR-5] hasReferences tells a reference list from an inline one', () => {
        expect(hasReferences([{ action: 'a' }])).toBe(false);
        expect(hasReferences([{ action: 'a' }, { sharedStep: 'Log out' }])).toBe(true);
    });

    it('[FR-5] AC-5.4: references are expanded locally, one read per distinct group, each step marked with the group id', async () => {
        const { client, calls } = fakeClient({
            [`/projects/p1/shared-steps/${G_LOGIN}`]: ok({
                data: { ...group(G_LOGIN, 'Log in as Property Owner'), steps: [{ ordinal: 1, action: 'Open login', testData: null, expectedResult: 'Form' }, { ordinal: 2, action: 'Submit' }] },
            }),
        });

        const expanded = await expandSent(client, 'p1', [{ sharedStepGroupId: G_LOGIN }, { action: 'Check' }, { sharedStepGroupId: G_LOGIN }]);

        expect(expanded.ok && expanded.steps.map((s) => [s.action, s.sharedStepGroupId])).toEqual([
            ['Open login', G_LOGIN],
            ['Submit', G_LOGIN],
            ['Check', undefined],
            ['Open login', G_LOGIN],
            ['Submit', G_LOGIN],
        ]);
        expect(calls).toHaveLength(1);
    });

    it('[FR-5] a group that cannot be read refuses the expansion', async () => {
        const { client } = fakeClient({ [`/projects/p1/shared-steps/${G_LOGIN}`]: refused(404) });
        expect((await expandSent(client, 'p1', [{ sharedStepGroupId: G_LOGIN }])).ok).toBe(false);
    });
});
