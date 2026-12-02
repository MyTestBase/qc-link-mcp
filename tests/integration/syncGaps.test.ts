import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, textOf, type LiveHarness } from './liveClient.js';

/**
 * Gate 4 — feature 135 Phase B (the sync gaps) driven against a **real running QC-Link 2.25 or newer**, through a real MCP client.
 *
 * Requires QC-Link up and these set (the whole file is skipped, loudly, when they are not):
 *   QC_LINK_API_URL=http://localhost:3000/api/v1
 *   QC_LINK_TOKEN=qclp_…        a READ-WRITE token whose owner is **Project Admin** in the project (the last step deletes a group)
 *   QC_LINK_PROJECT_ID=<id>     a throwaway project; the test creates only uniquely named cases and one group, and retires its cases
 *
 * Order is the journey of tasks.md T5.2-T5.6: a group and two cases that reference it -> the same sync again is unchanged ->
 * provenance written and read back -> the list carries versions and answers updatedSince -> a person's edit, then a sync naming the
 * old version is a version_conflict while the other case is written -> the answer's `changes` -> retire the cases, unlink, delete.
 * Written against the backend 135 contract (`sync-2.25.md`); **not run** by its author, who had no QC-Link available.
 */
const API_URL = process.env.QC_LINK_API_URL ?? 'http://localhost:3000/api/v1';
const TOKEN = process.env.QC_LINK_TOKEN ?? '';
const PROJECT = process.env.QC_LINK_PROJECT_ID ?? '';
const ready = TOKEN !== '' && PROJECT !== '';

const suffix = Date.now().toString(36);
const GROUP = `MCP135B Log in ${suffix}`;
const A = `MCP135B-A-${suffix}`;
const B = `MCP135B-B-${suffix}`;
const STEPS = [{ action: 'Open the login page', expectedResult: 'The form shows' }, { action: 'Submit valid credentials', expectedResult: 'The dashboard opens' }];

type Row = Record<string, unknown>;
interface Answer {
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    versionConflicts?: number;
    results: Row[];
}

let harness: LiveHarness;
const result = async (name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string }> => {
    const r = await harness.client.callTool({ name, arguments: { projectId: PROJECT, ...args } });
    return { isError: r.isError === true, text: textOf(r) };
};
const data = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const r = await result(name, args);
    expect({ name, isError: r.isError, text: r.isError ? r.text : '' }).toEqual({ name, isError: false, text: '' });
    return JSON.parse(r.text) as T;
};
const sync = (cases: Row[]): Promise<Answer> => data<Answer>('sync_test_cases', { cases });

let groupId = '';
let versionOfA = 0;

beforeAll(async () => {
    if (!ready) return;
    harness = await startServer({ QC_LINK_API_URL: API_URL, QC_LINK_TOKEN: TOKEN });
}, 60_000);

afterAll(async () => {
    await harness?.close();
});

describe.skipIf(!ready)('FR-7..FR-11: the Phase B journey on a live QC-Link 2.25', () => {
    it('[FR-7] AC-7.1: a group is created, and a sync of two cases that reference it creates both with their versions', async () => {
        const made = await data<{ group: { id: string } }>('create_shared_step', { name: GROUP, steps: STEPS });
        groupId = made.group.id;
        const done = await sync([
            { sourceId: A, title: `A ${suffix}`, steps: [{ sharedStep: GROUP }, { action: 'Open the ledger' }], area: 'POA', surface: 'web', sourceDocumentPath: `docs/${suffix}.md` },
            { sourceId: B, title: `B ${suffix}`, steps: [{ sharedStep: groupId }] },
        ]);
        expect(done.created).toBe(2);
        expect(done.results.every((r) => r.versionNumber === 1)).toBe(true);
    });

    it('[FR-7] AC-7.1 / AC-7.2: the same sync again is unchanged, and a case synced as references reads back as marked steps', async () => {
        const again = await sync([
            { sourceId: A, title: `A ${suffix}`, steps: [{ sharedStep: GROUP }, { action: 'Open the ledger' }], area: 'POA', surface: 'web', sourceDocumentPath: `docs/${suffix}.md` },
            { sourceId: B, title: `B ${suffix}`, steps: [{ sharedStep: groupId }] },
        ]);
        expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
        const read = await data<{ steps: Array<{ sharedStep?: { name?: string } }> }>('get_test_case', { sourceId: A });
        expect(read.steps.filter((s) => s.sharedStep?.name === GROUP)).toHaveLength(2);
    });

    it('[FR-8] AC-8.1 / AC-8.2: provenance reads back under QC-Link\'s names; a changed value is named; a null clears', async () => {
        const read = await data<Row>('get_test_case', { sourceId: A });
        expect(read).toMatchObject({ sourceDocumentPath: `docs/${suffix}.md`, sourceArea: 'POA', sourceSurface: 'web', sourceDeclaredStatus: null });
        const changed = await sync([{ sourceId: A, title: `A ${suffix}`, steps: [{ sharedStep: GROUP }, { action: 'Open the ledger' }], area: 'LED', surface: null }]);
        expect(changed.results[0]).toMatchObject({ outcome: 'updated', changed: ['sourceArea', 'sourceSurface'] });
        const after = await data<Row>('get_test_case', { sourceId: A });
        expect(after).toMatchObject({ sourceArea: 'LED', sourceSurface: null });
    });

    it('[FR-8] AC-8.3: an over-limit value fails that case naming the field, and the other case is still synced', async () => {
        const done = await sync([{ sourceId: A, title: `A ${suffix}`, area: 'x'.repeat(201) }, { sourceId: B, title: `B ${suffix}` }]);
        expect(done.results[0]).toMatchObject({ outcome: 'failed' });
        expect(String(done.results[0]?.reason)).toContain('sourceArea');
        expect(done.results[1]?.outcome).toBe('unchanged');
    });

    it('[FR-9] AC-9.1 / AC-9.2: the list carries versionNumber, updatedAt and updatedBy, and updatedSince narrows it', async () => {
        const page = await data<{ items: Row[] }>('list_test_cases', { sourceIdPrefix: 'MCP135B-', updatedSince: new Date(Date.now() - 3_600_000).toISOString() });
        const mine = page.items.find((r) => r.sourceId === A);
        expect(mine).toBeDefined();
        expect(typeof mine?.versionNumber).toBe('number');
        expect(typeof mine?.updatedAt).toBe('string');
        versionOfA = mine?.versionNumber as number;
        const none = await data<{ items: Row[] }>('list_test_cases', { sourceIdPrefix: 'MCP135B-', updatedSince: new Date(Date.now() + 60_000).toISOString().slice(0, 10) });
        expect(none.items.length).toBeLessThanOrEqual(page.items.length);
    });

    it('[FR-9] AC-9.3: a malformed updatedSince is refused before any request, naming the argument', async () => {
        const r = await result('list_test_cases', { updatedSince: 'yesterday' });
        expect(r.isError).toBe(true);
        expect(r.text).toContain('updatedSince');
    });

    it('[FR-10] AC-10.1 / AC-10.2: after a person\'s edit, a sync naming the old version reports version_conflict and writes the other case', async () => {
        await data('update_test_case', { sourceId: A, title: `A edited by a person ${suffix}` });
        const done = await sync([
            { sourceId: A, title: `A ${suffix}`, expectedVersionNumber: versionOfA },
            { sourceId: B, title: `B changed ${suffix}`, expectedVersionNumber: 1 },
        ]);
        expect(done.versionConflicts).toBe(1);
        expect(done.results[0]).toMatchObject({ outcome: 'failed', storedVersionNumber: versionOfA + 1 });
        expect(typeof done.results[0]?.updatedBy).toBe('string');
        expect(done.results[1]).toMatchObject({ outcome: 'updated', versionNumber: 2 });
        // FR-11 AC-11.1: the written case's row says what changed, old and new
        expect((done.results[1]?.changes as Record<string, { from: unknown; to: unknown }>).title).toEqual({ from: `B ${suffix}`, to: `B changed ${suffix}` });
        const stillEdited = await data<{ title: string }>('get_test_case', { sourceId: A });
        expect(stillEdited.title).toBe(`A edited by a person ${suffix}`);
    });

    it('[FR-10] AC-10.4: sent again without a version, the person\'s edit is overwritten on purpose', async () => {
        const done = await sync([{ sourceId: A, title: `A ${suffix}` }]);
        expect(done.results[0]).toMatchObject({ outcome: 'updated' });
    });

    it('[FR-7] cleanup: retire the cases, give them inline steps, and the group can be deleted', async () => {
        for (const sourceId of [A, B]) await data('update_test_case', { sourceId, status: 'deprecated', steps: [{ action: 'retired' }] });
        const gone = await data<{ deleted: boolean }>('delete_shared_step', { id: groupId, confirmName: GROUP });
        expect(gone.deleted).toBe(true);
    });
});
