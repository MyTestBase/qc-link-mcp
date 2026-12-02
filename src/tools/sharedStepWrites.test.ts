import { describe, it, expect } from 'vitest';
import { createSharedStep, updateSharedStep, deleteSharedStep } from './sharedStepWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { classifyFailure, type QcLinkResult } from '../client/errors.js';

/**
 * FR-2, FR-3, FR-4, NFR-3, NFR-4 (feature 135) — the shared step group write tools, against
 * `sharedStep.service.ts`: create answers 201 with the group, replace answers 200 and rewrites the whole step list,
 * delete answers `{success, message}` and refuses a group in use with 409 `SHARED_STEP_IN_USE`. QC-Link has no
 * duplicate-name check of its own (an unhandled 500), so the tools pre-check the list.
 */
const G1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const G2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const LIST = '/projects/p1/shared-steps';
const ONE = `${LIST}/${G1}`;
const USAGE = `${ONE}/usage`;

const summary = (id: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    name,
    description: null,
    stepCount: 2,
    usageCount: 0,
    ...extra,
});
const detail = (id: string, name: string, steps: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): QcLinkResult<unknown> =>
    ok({ success: true, data: { ...summary(id, name, { stepCount: steps.length }), steps: steps.map((s, i) => ({ ordinal: i + 1, ...s })), ...extra } });

const STEPS = [{ action: 'Open the login page', expectedResult: 'The form shows' }, { action: 'Submit', testData: 'user / pass' }];

const inUse = (n: number): QcLinkResult<unknown> => ({
    ok: false,
    failure: classifyFailure(409, `This shared step group is referenced by ${n} test case(s) and cannot be deleted.`, { code: 'SHARED_STEP_IN_USE' }),
});

describe('FR-2: create_shared_step', () => {
    it('[FR-2] AC-2.1: a new group is created with one POST and the answer gives its id, name and steps', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [] }), [ONE]: detail(G1, 'Log in', STEPS) },
            { [`POST ${LIST}`]: ok({ success: true, data: summary(G1, 'Log in') }) }
        );

        const view = parse<{ created: boolean; group: { id: string; name: string; stepCount: number; steps: unknown[] } }>(
            await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', description: 'Login flow', steps: STEPS })
        );

        expect(view.created).toBe(true);
        expect(view.group).toMatchObject({ id: G1, name: 'Log in', stepCount: 2 });
        expect(view.group.steps).toHaveLength(2);
        expect(writes).toEqual([{ method: 'POST', path: LIST, body: { name: 'Log in', description: 'Login flow', steps: STEPS } }]);
    });

    it('[FR-2] AC-2.2 / NFR-4: the same group sent twice creates nothing and says identical', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS) }, {});

        const view = parse<{ created: boolean; alreadyExists: boolean; identical: boolean; group: { id: string } }>(
            await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: STEPS })
        );

        expect(view).toMatchObject({ created: false, alreadyExists: true, identical: true });
        expect(view.group.id).toBe(G1);
        expect(writes).toEqual([]);
    });

    it('[FR-2] AC-2.2: the same name with different steps is never overwritten: it names the holder and points at update_shared_step', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: ok({ data: [summary(G1, 'Log in', { usageCount: 4 })] }), [ONE]: detail(G1, 'Log in', STEPS) }, {});

        const view = parse<{ created: boolean; alreadyExists: boolean; identical?: boolean; group: { id: string; usageCount: number }; next: string }>(
            await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: [{ action: 'Different' }] })
        );

        expect(view).toMatchObject({ created: false, alreadyExists: true });
        expect(view.identical).toBeUndefined();
        expect(view.group).toMatchObject({ id: G1, usageCount: 4 });
        expect(view.next).toContain('update_shared_step');
        expect(writes).toEqual([]);
    });

    it('[FR-2] AC-2.3: empty steps, a step with no action, an over-long name and an unknown key are refused by the schema before any request', () => {
        const base = { projectId: 'p1', name: 'x', steps: [{ action: 'a' }] };
        expect(createSharedStep.schema.safeParse(base).success).toBe(true);
        expect(createSharedStep.schema.safeParse({ ...base, steps: [] }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, steps: [{ testData: 'only' }] }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, steps: [{ action: '  ' }] }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, name: 'n'.repeat(256) }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, name: '   ' }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, steps: [{ action: 'a', extra: 1 }] }).success).toBe(false);
        expect(createSharedStep.schema.safeParse({ ...base, steps: Array.from({ length: 201 }, () => ({ action: 'a' })) }).success).toBe(false);
    });

    it('[FR-2] AC-2.4 / NFR-3: a Viewer\'s 403 on the create is shown as received, sent once, and not retried', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: ok({ data: [] }) }, { [`POST ${LIST}`]: refused(403) });

        const r = refusalOf(await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: STEPS }));

        expect(r.reason).toBe('refused');
        expect(writes).toHaveLength(1);
    });

    it('[FR-2] a refused list read stops the create: a refusal is not an empty library', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: refused(404) }, {});
        expect(refusalOf(await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: STEPS })).reason).toBe('not_found');
        expect(writes).toEqual([]);
    });

    it('[FR-2] NFR-4: a duplicate that slipped in between the check and the write (QC-Link\'s 500) is shown with "read the list before repeating"', async () => {
        const { client } = fakeWriteClient({ [LIST]: ok({ data: [] }) }, { [`POST ${LIST}`]: { ok: false, failure: classifyFailure(500, 'Internal error id 7') } });

        const r = refusalOf(await createSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: STEPS }));

        expect(r.reason).toBe('server_error');
        expect(r.text).toContain('Read the group list with get_shared_steps before repeating');
    });

    it('[FR-2] the description is the reviewed contract text and says it changes QC-Link', () => {
        expect(createSharedStep.description).toMatch(/^CHANGES QC-LINK: create a shared step group in a project/);
        expect(createSharedStep.description).toContain('Needs the Tester role in the project; a Viewer is refused by QC-Link. Nothing here deletes.');
    });
});

describe('FR-3: update_shared_step', () => {
    const NEW_STEPS = [{ action: 'Open the sign-in page' }, { action: 'Submit' }, { action: 'See the dashboard' }];

    it('[FR-3] AC-3.1: a group with no users is replaced in one PUT of the whole list, with before and after counts', async () => {
        const { client, writes } = fakeWriteClient(
            {
                [LIST]: ok({ data: [summary(G1, 'Log in')] }),
                [ONE]: detail(G1, 'Log in', STEPS),
                [USAGE]: ok({ data: { count: 0, testCases: [] } }),
            },
            { [`PUT ${ONE}`]: ok({ success: true, data: summary(G1, 'Log in') }) }
        );

        const view = parse<{ updated: boolean; stepsBefore: number; stepsAfter: number; replacedWholeList: boolean; casesAffected: number }>(
            await updateSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: NEW_STEPS })
        );

        expect(view).toMatchObject({ updated: true, stepsBefore: 2, replacedWholeList: true, casesAffected: 0 });
        expect(writes).toEqual([{ method: 'PUT', path: ONE, body: { name: 'Log in', steps: NEW_STEPS } }]);
    });

    it('[FR-3] AC-3.2 / NFR-4: with users and no confirmUsage nothing is written; the first ten cases are listed and the count to repeat is named', async () => {
        const cases = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, key: `K-${i}`, title: `Case ${i}`, status: 'ready' }));
        const { client, writes, reads } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in', { usageCount: 14 })] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 14, testCases: cases } }) },
            {}
        );

        const view = parse<{ updated: boolean; needsConfirmation: boolean; usageCount: number; cases: unknown[]; next: string }>(
            await updateSharedStep.run(client, { projectId: 'p1', id: G1, steps: NEW_STEPS })
        );

        expect(view).toMatchObject({ updated: false, needsConfirmation: true, usageCount: 14 });
        expect(view.cases).toHaveLength(10);
        expect(view.next).toContain('confirmUsage: 14');
        expect(writes).toEqual([]);
        expect(reads.find((r) => r.path === USAGE)?.query).toEqual({ page: 1, limit: 10 });
    });

    it('[FR-3] AC-3.2: a wrong confirmUsage refuses again with the live count', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 15, testCases: [] } }) },
            {}
        );

        const view = parse<{ needsConfirmation: boolean; usageCount: number }>(await updateSharedStep.run(client, { projectId: 'p1', id: G1, steps: NEW_STEPS, confirmUsage: 14 }));

        expect(view).toMatchObject({ needsConfirmation: true, usageCount: 15 });
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.2: the exact confirmUsage applies the change and reports how many cases it reaches', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 14, testCases: [] } }) },
            { [`PUT ${ONE}`]: ok({ data: summary(G1, 'Log in') }) }
        );

        const view = parse<{ updated: boolean; casesAffected: number }>(await updateSharedStep.run(client, { projectId: 'p1', id: G1, steps: NEW_STEPS, confirmUsage: 14 }));

        expect(view).toMatchObject({ updated: true, casesAffected: 14 });
        expect(writes).toHaveLength(1);
    });

    it('[FR-3] AC-3.3 / NFR-4: sending what the group already holds changes nothing, and asks no usage question', async () => {
        const { client, writes, reads } = fakeWriteClient({ [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS) }, {});

        const view = parse<{ updated: boolean; unchanged: boolean }>(await updateSharedStep.run(client, { projectId: 'p1', name: 'Log in', steps: STEPS }));

        expect(view).toMatchObject({ updated: false, unchanged: true });
        expect(writes).toEqual([]);
        expect(reads.some((r) => r.path === USAGE)).toBe(false);
    });

    it('[FR-3] AC-3.4: a rename sends the new name with the whole list', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 0, testCases: [] } }) },
            { [`PUT ${ONE}`]: ok({ data: summary(G1, 'Sign in') }) }
        );

        await updateSharedStep.run(client, { projectId: 'p1', id: G1, newName: 'Sign in', steps: STEPS });

        expect(writes[0]?.body).toEqual({ name: 'Sign in', steps: STEPS });
    });

    it('[FR-3] a rename without steps keeps the group\'s own steps: they are read and sent back, never dropped', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 0, testCases: [] } }) },
            { [`PUT ${ONE}`]: ok({ data: summary(G1, 'Sign in') }) }
        );

        const view = parse<{ updated: boolean; replacedWholeList: boolean }>(await updateSharedStep.run(client, { projectId: 'p1', id: G1, newName: 'Sign in' }));

        expect(view).toMatchObject({ updated: true, replacedWholeList: false });
        expect(writes[0]?.body).toEqual({ name: 'Sign in', steps: STEPS });
    });

    it('[FR-3] a call that names nothing to change is refused before any request', async () => {
        const { client, writes } = fakeWriteClient({}, {});
        expect(refusalOf(await updateSharedStep.run(client, { projectId: 'p1', id: G1 })).reason).toBe('invalid_arguments');
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.5: a rename onto another group\'s name is refused naming that group, and nothing is written', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: ok({ data: [summary(G1, 'Log in'), summary(G2, 'Sign in')] }), [ONE]: detail(G1, 'Log in', STEPS) }, {});

        const view = parse<{ updated: boolean; alreadyExists: boolean; group: { id: string } }>(await updateSharedStep.run(client, { projectId: 'p1', id: G1, newName: 'Sign in', steps: STEPS }));

        expect(view).toMatchObject({ updated: false, alreadyExists: true });
        expect(view.group.id).toBe(G2);
        expect(writes).toEqual([]);
    });

    it('[FR-3] AC-3.6: an unknown group is not_found with the nearest names; nothing is written', async () => {
        const { client, writes } = fakeWriteClient({ [LIST]: ok({ data: [summary(G1, 'Log in')] }) }, {});

        const r = refusalOf(await updateSharedStep.run(client, { projectId: 'p1', name: 'Log inn', steps: STEPS }));

        expect(r.reason).toBe('not_found');
        expect(r.text).toContain('Nearest: Log in');
        expect(writes).toEqual([]);
    });

    it('[FR-3] a Viewer\'s 403 on the PUT is shown as received and sent once', async () => {
        const { client, writes } = fakeWriteClient(
            { [LIST]: ok({ data: [summary(G1, 'Log in')] }), [ONE]: detail(G1, 'Log in', STEPS), [USAGE]: ok({ data: { count: 0, testCases: [] } }) },
            { [`PUT ${ONE}`]: refused(403) }
        );
        expect(refusalOf(await updateSharedStep.run(client, { projectId: 'p1', id: G1, steps: NEW_STEPS })).reason).toBe('refused');
        expect(writes).toHaveLength(1);
    });

    it('[FR-3] AC-3.7: neither or both of id and name, a non-UUID id and an empty step list are refused before any request', async () => {
        const { client, reads } = fakeWriteClient({}, {});
        expect(refusalOf(await updateSharedStep.run(client, { projectId: 'p1', steps: STEPS })).reason).toBe('invalid_arguments');
        expect(refusalOf(await updateSharedStep.run(client, { projectId: 'p1', id: G1, name: 'x', steps: STEPS })).reason).toBe('invalid_arguments');
        expect(refusalOf(await updateSharedStep.run(client, { projectId: 'p1', id: 'nope', steps: STEPS })).reason).toBe('invalid_arguments');
        expect(reads).toEqual([]);
        expect(updateSharedStep.schema.safeParse({ projectId: 'p1', id: G1, steps: [] }).success).toBe(false);
        expect(updateSharedStep.schema.safeParse({ projectId: 'p1', id: G1, steps: STEPS, confirmUsage: -1 }).success).toBe(false);
    });
});

describe('FR-4: delete_shared_step', () => {
    it('[FR-4] AC-4.1: with the exact name and no users the group is deleted with one DELETE and its name is reusable', async () => {
        const { client, writes } = fakeWriteClient({ [ONE]: detail(G1, 'Log in', STEPS) }, { [`DELETE ${ONE}`]: ok({ success: true, message: 'Shared step group deleted' }) });

        const view = parse<{ deleted: boolean; name: string; nameReusable: boolean }>(await deleteSharedStep.run(client, { projectId: 'p1', id: G1, confirmName: 'Log in' }));

        expect(view).toEqual({ deleted: true, name: 'Log in', nameReusable: true });
        expect(writes).toEqual([{ method: 'DELETE', path: ONE, body: undefined }]);
    });

    it('[FR-4] AC-4.2: a wrong, differently-cased or padded confirmName deletes nothing and tells the name and the usage count', async () => {
        for (const confirmName of ['log in', 'Log in ', 'Log', 'Different']) {
            const { client, writes } = fakeWriteClient({ [ONE]: detail(G1, 'Log in', STEPS, { usageCount: 3 }) }, {});

            const view = parse<{ deleted: boolean; name: string; usageCount: number; next: string }>(await deleteSharedStep.run(client, { projectId: 'p1', id: G1, confirmName }));

            expect(view, confirmName).toMatchObject({ deleted: false, name: 'Log in', usageCount: 3 });
            expect(view.next).toContain('confirmName');
            expect(writes, confirmName).toEqual([]);
        }
    });

    it('[FR-4] AC-4.3: QC-Link\'s 409 SHARED_STEP_IN_USE is shown with its own sentence, the count and the usage-read pointer', async () => {
        const { client, writes } = fakeWriteClient({ [ONE]: detail(G1, 'Log in', STEPS, { usageCount: 3 }) }, { [`DELETE ${ONE}`]: inUse(3) });

        const r = refusalOf(await deleteSharedStep.run(client, { projectId: 'p1', id: G1, confirmName: 'Log in' }));

        expect(r.reason).toBe('conflict');
        expect(r.text).toContain('referenced by 3 test case(s)');
        expect(r.text).toContain('3 cases use it; read them with get_shared_steps (id, usage: true)');
        expect(writes).toHaveLength(1);
    });

    it('[FR-4] AC-4.4: a list of ids is refused by the schema and a comma list by the id check, before any request', async () => {
        expect(deleteSharedStep.schema.safeParse({ projectId: 'p1', id: [G1, G2], confirmName: 'x' }).success).toBe(false);
        const { client, reads, writes } = fakeWriteClient({}, {});
        expect(refusalOf(await deleteSharedStep.run(client, { projectId: 'p1', id: `${G1},${G2}`, confirmName: 'x' })).reason).toBe('invalid_arguments');
        expect(reads).toEqual([]);
        expect(writes).toEqual([]);
        expect(deleteSharedStep.schema.safeParse({ projectId: 'p1', id: G1 }).success).toBe(false);
        expect(deleteSharedStep.schema.safeParse({ projectId: 'p1', id: G1, confirmName: '' }).success).toBe(false);
    });

    it('[FR-4] AC-4.5 / NFR-3: a Tester\'s 403 is shown as received, sent once and never retried', async () => {
        const { client, writes } = fakeWriteClient({ [ONE]: detail(G1, 'Log in', STEPS) }, { [`DELETE ${ONE}`]: refused(403) });

        const r = refusalOf(await deleteSharedStep.run(client, { projectId: 'p1', id: G1, confirmName: 'Log in' }));

        expect(r.reason).toBe('refused');
        expect(writes).toHaveLength(1);
    });

    it('[FR-4] a group that is not there is not_found and nothing is deleted', async () => {
        const { client, writes } = fakeWriteClient({ [ONE]: refused(404) }, {});
        expect(refusalOf(await deleteSharedStep.run(client, { projectId: 'p1', id: G1, confirmName: 'x' })).reason).toBe('not_found');
        expect(writes).toEqual([]);
    });

    it('[NFR-3] the description is the reviewed contract text, one group per call, and says it is the only deleting tool', () => {
        expect(deleteSharedStep.description).toMatch(/^CHANGES QC-LINK: delete ONE shared step group, found by id, only when no test case uses it\./);
        expect(deleteSharedStep.description).toContain('One group per call; there is no bulk form.');
        expect(deleteSharedStep.description).toContain('this is the only tool here that deletes anything.');
    });
});
