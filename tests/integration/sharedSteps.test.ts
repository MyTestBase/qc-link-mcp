import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, textOf, type LiveHarness } from './liveClient.js';

/**
 * Gate 4 — feature 135 Phase A (shared steps) driven against a **real running QC-Link**, through a real MCP client.
 *
 * Requires QC-Link up and these set (the whole file is skipped, loudly, when they are not):
 *   QC_LINK_API_URL=http://localhost:3000/api/v1
 *   QC_LINK_TOKEN=qclp_…        a READ-WRITE token whose owner is **Project Admin** in the project (the last step deletes a group)
 *   QC_LINK_PROJECT_ID=<id>     a throwaway project; the test creates and removes only its own uniquely named group and case
 *
 * Order is the journey of tasks.md T2.1-T3.2: create a group -> read it -> a case that uses it -> read the case's marks ->
 * usage -> update with confirmation -> the same update again is unchanged -> delete is refused while used (409 + count) ->
 * unlink the case, delete, and the name is free again.
 */
const API_URL = process.env.QC_LINK_API_URL ?? 'http://localhost:3000/api/v1';
const TOKEN = process.env.QC_LINK_TOKEN ?? '';
const PROJECT = process.env.QC_LINK_PROJECT_ID ?? '';
const ready = TOKEN !== '' && PROJECT !== '';

const suffix = Date.now().toString(36);
const GROUP = `MCP135 Log in ${suffix}`;
const STEPS = [
    { action: 'Open the login page', expectedResult: 'The form shows' },
    { action: 'Submit valid credentials', testData: 'user / pass', expectedResult: 'The dashboard opens' },
];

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

let groupId = '';
let caseId = '';
let caseKey = '';

beforeAll(async () => {
    if (!ready) return;
    harness = await startServer({ QC_LINK_API_URL: API_URL, QC_LINK_TOKEN: TOKEN });
}, 60_000);

afterAll(async () => {
    await harness?.close();
});

describe.skipIf(!ready)('FR-1..FR-6, NFR-1..NFR-4: the shared step journey on a live QC-Link', () => {
    it('[NFR-1] a read-write token is offered the four group tools and get_shared_steps is among the read tools', async () => {
        const names = (await harness.client.listTools()).tools.map((t) => t.name);
        for (const name of ['get_shared_steps', 'create_shared_step', 'update_shared_step', 'delete_shared_step']) expect(names).toContain(name);
    });

    it('[FR-2] AC-2.1: a group is created with its steps', async () => {
        const made = await data<{ created: boolean; group: { id: string; name: string; stepCount: number } }>('create_shared_step', { name: GROUP, description: 'created by the 135 integration test', steps: STEPS });
        expect(made.created).toBe(true);
        expect(made.group.stepCount).toBe(2);
        groupId = made.group.id;
    });

    it('[FR-2] AC-2.2 / NFR-4: creating the same group again creates nothing and says identical', async () => {
        const again = await data<{ created: boolean; alreadyExists: boolean; identical: boolean }>('create_shared_step', { name: GROUP, description: 'created by the 135 integration test', steps: STEPS });
        expect(again).toMatchObject({ created: false, alreadyExists: true, identical: true });
    });

    it('[FR-1] AC-1.1 / AC-1.2: the group is in the list and is read by exact name with its steps in order', async () => {
        const list = await data<{ groups: Array<{ id: string; name: string }>; total: number; truncated: boolean }>('get_shared_steps', {});
        expect(list.groups.some((g) => g.id === groupId) || list.truncated).toBe(true);

        const one = await data<{ group: { id: string; steps: Array<{ position: number; action: string }> } }>('get_shared_steps', { name: GROUP });
        expect(one.group.id).toBe(groupId);
        expect(one.group.steps.map((s) => s.action)).toEqual(STEPS.map((s) => s.action));
    });

    it('[FR-1] AC-1.3: an unknown name is a not_found refusal with the nearest names, not an empty result', async () => {
        const r = await result('get_shared_steps', { name: `${GROUP} nope` });
        expect(r.isError).toBe(true);
        expect(r.text).toContain('not_found');
        expect(r.text).toContain('Nearest');
    });

    it('[FR-5] AC-5.1: a case is created with the group and then one inline step', async () => {
        const made = await data<{ created: boolean; case: { id: string; key: string }; sharedSteps: Array<{ position: number; name: string }> }>('create_test_case', {
            title: `MCP135 case ${suffix}`,
            steps: [{ sharedStep: GROUP }, { action: 'See the dashboard', expectedResult: 'Widgets show' }],
        });
        expect(made.created).toBe(true);
        expect(made.sharedSteps).toEqual([{ position: 1, name: GROUP, id: groupId }]);
        caseId = made.case.id;
        caseKey = made.case.key;
    });

    it('[FR-5] AC-5.2: a reference to a group that does not exist is refused by name and no case is created', async () => {
        const r = await result('create_test_case', { title: `MCP135 never ${suffix}`, steps: [{ sharedStep: `${GROUP} nope` }] });
        expect(r.isError).toBe(true);
        expect(r.text).toContain('does not exist in this project (steps[0])');
    });

    it('[FR-6] AC-6.1 / AC-6.2: get_test_case marks the group steps with {id, name} and the inline step with nothing', async () => {
        const detail = await data<{ steps: Array<{ action: string; sharedStep?: { id: string; name?: string } }> }>('get_test_case', { testCaseId: caseId });
        expect(detail.steps.map((s) => s.action)).toEqual([...STEPS.map((s) => s.action), 'See the dashboard']);
        expect(detail.steps[0]?.sharedStep).toEqual({ id: groupId, name: GROUP });
        expect(detail.steps[1]?.sharedStep).toEqual({ id: groupId, name: GROUP });
        expect(detail.steps[2]).not.toHaveProperty('sharedStep');
    });

    it('[FR-5] AC-5.4: the same references again are unchanged: no write', async () => {
        const again = await data<{ updated: boolean }>('update_test_case', { testCaseId: caseId, steps: [{ sharedStep: GROUP }, { action: 'See the dashboard', expectedResult: 'Widgets show' }] });
        expect(again.updated).toBe(false);
    });

    it('[FR-1] AC-1.4: usage is one case, with QC-Link\'s own count', async () => {
        const usage = await data<{ usageCount: number; cases: Array<{ key: string }>; hasMore: boolean }>('get_shared_steps', { id: groupId, usage: true });
        expect(usage.usageCount).toBe(1);
        expect(usage.cases.map((c) => c.key)).toEqual([caseKey]);
        expect(usage.hasMore).toBe(false);
    });

    const CHANGED = [...STEPS, { action: 'Log out', expectedResult: 'The login page shows' }];

    it('[FR-3] AC-3.2: with a case using the group, an update without confirmUsage writes nothing and lists the case', async () => {
        const held = await data<{ updated: boolean; needsConfirmation: boolean; usageCount: number; cases: Array<{ key: string }> }>('update_shared_step', { id: groupId, steps: CHANGED });
        expect(held).toMatchObject({ updated: false, needsConfirmation: true, usageCount: 1 });
        expect(held.cases.map((c) => c.key)).toEqual([caseKey]);
    });

    it('[FR-3] AC-3.1: with confirmUsage equal to the count the whole list is replaced', async () => {
        const done = await data<{ updated: boolean; stepsBefore: number; stepsAfter: number; casesAffected: number }>('update_shared_step', { id: groupId, steps: CHANGED, confirmUsage: 1 });
        expect(done).toMatchObject({ updated: true, stepsBefore: 2, stepsAfter: 3, casesAffected: 1 });
    });

    it('[FR-3] AC-3.3 / NFR-4: the second identical update is unchanged', async () => {
        const again = await data<{ updated: boolean; unchanged: boolean }>('update_shared_step', { id: groupId, steps: CHANGED, confirmUsage: 1 });
        expect(again).toMatchObject({ updated: false, unchanged: true });
    });

    it('[FR-4] AC-4.2: a wrong confirmName deletes nothing', async () => {
        const held = await data<{ deleted: boolean; usageCount: number }>('delete_shared_step', { id: groupId, confirmName: GROUP.toLowerCase() });
        expect(held).toMatchObject({ deleted: false, usageCount: 1 });
    });

    it('[FR-4] AC-4.3: the delete is refused while a case uses the group: QC-Link\'s 409 with the count and the usage pointer', async () => {
        const r = await result('delete_shared_step', { id: groupId, confirmName: GROUP });
        expect(r.isError).toBe(true);
        expect(r.text).toContain('SHARED_STEP_IN_USE');
        expect(r.text).toContain('1 case use it; read them with get_shared_steps (id, usage: true)');
    });

    it('[FR-5] AC-5.5: replacing the reference with inline steps (unlinking the case) is a change that says so', async () => {
        const changed = await data<{ updated: boolean; changed: string[]; stepsNote: string }>('update_test_case', { testCaseId: caseId, steps: [{ action: 'Standalone step' }] });
        expect(changed.updated).toBe(true);
        expect(changed.changed).toContain('steps');
        expect(changed.stepsNote).toContain(`(${GROUP}) were replaced by copies`);
    });

    it('[FR-4] AC-4.1: with no case using it the group is deleted, and its name is reusable', async () => {
        const gone = await data<{ deleted: boolean; nameReusable: boolean }>('delete_shared_step', { id: groupId, confirmName: GROUP });
        expect(gone).toEqual({ deleted: true, name: GROUP, nameReusable: true });

        const reused = await data<{ created: boolean; group: { id: string } }>('create_shared_step', { name: GROUP, steps: [{ action: 'Fresh' }] });
        expect(reused.created).toBe(true);
        expect(reused.group.id).not.toBe(groupId);
        // Leave the project as found: remove the group made just now.
        await data('delete_shared_step', { id: reused.group.id, confirmName: GROUP });
    });
});
