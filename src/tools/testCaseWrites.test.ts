import { describe, it, expect } from 'vitest';
import { createTestCase, updateTestCase } from './testCaseWrites.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import type { QcLinkResult } from '../client/errors.js';

/**
 * FR-4 / FR-5 (feature 128) — adding and updating test cases, against `qc-link-backend`'s shapes: a
 * folder is `{ id, name, parentFolderId }`, a created case is the bare row, the case list is
 * `{ data, total }` and its `labels` filter is a **substring** match (`testCaseListFilters.ts`).
 */
const CASES = '/projects/p1/test-cases';
const FOLDERS = '/projects/p1/test-folders';
const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'tc-1',
    key: 'ECOM-1',
    title: 'Renewal offer is shown',
    status: 'ready',
    priority: 'medium',
    labels: ['source:TC-ACH-001', 'level:ui'],
    currentVersionNumber: 3,
    typedSteps: [{ ordinal: 1, action: 'Open the lease', expectedResult: 'It opens' }],
    ...over,
});

interface Made {
    created: boolean;
    alreadyExists?: boolean;
    case: { id: string; key: string };
    foldersCreated: string[];
}
interface Changed {
    updated: boolean;
    changed: string[];
    version?: number;
}

describe('FR-4: create_test_case', () => {
    it('[FR-4] AC-4.1 / AC-4.4: a case is created with its steps, ready by default, and the answer gives its key and id', async () => {
        const { client, writes } = fakeWriteClient({}, { [`POST ${CASES}`]: ok(row()) });

        const view = parse<Made>(
            await createTestCase.run(client, {
                projectId: 'p1',
                title: 'Renewal offer is shown',
                steps: [{ action: 'Open the lease', expectedResult: 'It opens' }],
                preconditions: 'A lease is ending',
                priority: 'high',
            })
        );

        expect(view.created).toBe(true);
        expect(view.case).toEqual(expect.objectContaining({ id: 'tc-1', key: 'ECOM-1' }));
        expect(writes[0]?.body).toEqual({
            title: 'Renewal offer is shown',
            status: 'ready',
            preconditions: 'A lease is ending',
            steps: [{ action: 'Open the lease', expectedResult: 'It opens' }],
            priority: 'high',
        });
    });

    it('[FR-4] AC-4.2: missing folders are created top-down, existing ones are reused case-insensitively and never touched', async () => {
        const { client, writes } = fakeWriteClient(
            { [FOLDERS]: ok([{ id: 'f-po', name: 'Property Owner', parentFolderId: null }]) },
            {
                [`POST ${FOLDERS}`]: ok({ id: 'f-new', name: 'Leases' }),
                [`POST ${CASES}`]: ok(row()),
            }
        );

        const view = parse<Made>(await createTestCase.run(client, { projectId: 'p1', title: 'T', folderPath: ['property owner', 'Leases'] }));

        expect(view.foldersCreated).toEqual(['Leases']);
        expect(writes[0]).toEqual({ method: 'POST', path: FOLDERS, body: { name: 'Leases', parentFolderId: 'f-po' } });
        expect((writes[1]?.body as { folderId: string }).folderId).toBe('f-new');
        expect(writes.every((w) => w.method === 'POST')).toBe(true);
    });

    it('[FR-4] AC-4.3: a source ID is stored as a label, and asking again for it creates nothing', async () => {
        const { client, writes } = fakeWriteClient({ [CASES]: ok({ data: [row()], total: 1 }) }, {});

        const again = parse<Made>(await createTestCase.run(client, { projectId: 'p1', title: 'T', sourceId: 'TC-ACH-001' }));

        expect(again.created).toBe(false);
        expect(again.alreadyExists).toBe(true);
        expect(again.case.key).toBe('ECOM-1');
        expect(writes).toEqual([]);
    });

    it('[FR-4] AC-4.3: QC-Link\'s label filter is a substring match, so TC-ACH-001 is not mistaken for TC-ACH-0010', async () => {
        const lookalike = row({ id: 'tc-9', key: 'ECOM-9', labels: ['source:TC-ACH-0010'] });
        const { client, reads, writes } = fakeWriteClient(
            { [CASES]: ok({ data: [lookalike], total: 1 }) },
            { [`POST ${CASES}`]: ok(row()) }
        );

        const view = parse<Made>(await createTestCase.run(client, { projectId: 'p1', title: 'T', sourceId: 'TC-ACH-001' }));

        expect(reads[0]?.query.labels).toBe('source:TC-ACH-001');
        expect(view.created).toBe(true);
        expect((writes[0]?.body as { labels: string[] }).labels).toEqual(['source:TC-ACH-001']);
    });

    it('[FR-4] AC-4.5: a bad title, step, priority or source ID is refused at the boundary naming the field', () => {
        const base = { projectId: 'p1', title: 'T' };
        expect(createTestCase.schema.safeParse({ ...base, title: '  ' }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ ...base, steps: [{ action: '' }] }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ ...base, priority: 'urgent' }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ ...base, sourceId: 'has space' }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ ...base, sourceId: 'TC-ACH-001', priority: 'low' }).success).toBe(true);
    });

    it('[FR-4] both a folderPath and a folderId is refused before any request', async () => {
        const { client, reads, writes } = fakeWriteClient({}, {});

        expect(refusalOf(await createTestCase.run(client, { projectId: 'p1', title: 'T', folderPath: ['A'], folderId: 'f1' })).reason).toBe('invalid_arguments');
        expect(reads).toEqual([]);
        expect(writes).toEqual([]);
    });

    it('[FR-6] AC-6.1: QC-Link refusing the create is an error result that also says which folders were already made', async () => {
        const { client } = fakeWriteClient(
            { [FOLDERS]: ok([]) },
            { [`POST ${FOLDERS}`]: ok({ id: 'f-1', name: 'A' }), [`POST ${CASES}`]: refused(403) }
        );

        const text = refusalOf(await createTestCase.run(client, { projectId: 'p1', title: 'T', folderPath: ['A'] })).text;

        expect(text).toContain('Reason: refused');
        expect(text).toContain('Folders created before this failure: A');
    });
});

describe('FR-5: update_test_case', () => {
    it('[FR-5] AC-5.1: only the named fields are sent, with the version that was read, and the answer lists what changed', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(row()) },
            { [`PUT ${CASES}/tc-1`]: ok(row({ priority: 'high', currentVersionNumber: 4 })) }
        );

        const view = parse<Changed>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', priority: 'high', title: 'Renewal offer is shown' }));

        expect(view.updated).toBe(true);
        expect(view.changed).toEqual(['priority']);
        expect(view.version).toBe(4);
        expect(writes[0]?.body).toEqual({ priority: 'high', expectedVersionNumber: 3 });
    });

    it('[FR-5] AC-5.2: naming what the case already holds changes nothing and sends nothing', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(row()) }, {});

        const view = parse<Changed>(
            await updateTestCase.run(client, {
                projectId: 'p1',
                testCaseId: 'tc-1',
                title: 'Renewal offer is shown',
                priority: 'medium',
                steps: [{ action: 'Open the lease', expectedResult: 'It opens' }],
                labels: ['level:ui'],
            })
        );

        expect(view.updated).toBe(false);
        expect(view.changed).toEqual([]);
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.3: setting status deprecated retires the case, and the tool has no way to delete', async () => {
        const { client, writes } = fakeWriteClient(
            { '/projects/p1/test-cases/by-key/ECOM-1': ok(row()) },
            { [`PUT ${CASES}/tc-1`]: ok(row({ status: 'deprecated' })) }
        );

        const view = parse<Changed>(await updateTestCase.run(client, { projectId: 'p1', key: 'ECOM-1', status: 'deprecated' }));

        expect(view.changed).toEqual(['status']);
        expect(writes.map((w) => w.method)).toEqual(['PUT']);
        expect(updateTestCase.schema.shape).not.toHaveProperty('delete');
    });

    it('[FR-5] a case is found by its source ID, and replacing labels never drops the source label', async () => {
        const { client, writes } = fakeWriteClient(
            { [CASES]: ok({ data: [row()], total: 1 }), [`${CASES}/tc-1`]: ok(row()) },
            { [`PUT ${CASES}/tc-1`]: ok(row()) }
        );

        await updateTestCase.run(client, { projectId: 'p1', sourceId: 'TC-ACH-001', labels: ['level:api'] });

        expect((writes[0]?.body as { labels: string[] }).labels).toEqual(['level:api', 'source:TC-ACH-001']);
    });

    it('[FR-5] changed steps replace the list; the same steps in a different order are a change', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(row()) },
            { [`PUT ${CASES}/tc-1`]: ok(row()) }
        );

        const view = parse<Changed>(
            await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ action: 'Open the lease' }, { action: 'Click renew' }] })
        );

        expect(view.changed).toEqual(['steps']);
        expect((writes[0]?.body as { steps: unknown[] }).steps).toHaveLength(2);
    });

    it('[FR-5] AC-5.4: an unknown case, or a source ID nobody carries, is refused as not found', async () => {
        const gone = fakeWriteClient({ [`${CASES}/tc-x`]: refused(404) }, {});
        expect(refusalOf(await updateTestCase.run(gone.client, { projectId: 'p1', testCaseId: 'tc-x', priority: 'low' })).text).toContain('not_found');

        const none = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, {});
        expect(refusalOf(await updateTestCase.run(none.client, { projectId: 'p1', sourceId: 'TC-NOPE-1', priority: 'low' })).text).toContain('TC-NOPE-1');
    });

    it('[FR-5] a stale edit (QC-Link answers 409) is surfaced, not overwritten', async () => {
        const { client } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(row()) }, { [`PUT ${CASES}/tc-1`]: refused(409, 'Newer version exists') });

        const text = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', priority: 'high' })).text;

        expect(text).toContain('Reason: conflict');
    });

    it('[FR-5] the call must name exactly one way to find the case, and at least one field', async () => {
        const { client, reads } = fakeWriteClient({}, {});

        expect(refusalOf(await updateTestCase.run(client, { projectId: 'p1', priority: 'low' })).reason).toBe('invalid_arguments');
        expect(refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'a', key: 'K-1', priority: 'low' })).reason).toBe('invalid_arguments');
        expect(refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'a' })).reason).toBe('invalid_arguments');
        expect(reads).toEqual([]);
    });
});

/**
 * Feature 131 FR-4 — moving a case. QC-Link's case update takes `folderId`; the tree is a bare array of
 * `{ id, name, parentFolderId }`.
 */
describe('FR-4 (131): update_test_case moves a case', () => {
    const tree = ok([
        { id: 'f-a', name: 'Leases', parentFolderId: null },
        { id: 'f-b', name: 'Editor', parentFolderId: 'f-a' },
        { id: 'f-c', name: 'Renewals', parentFolderId: 'f-a' },
    ]);
    const here = row({ folderId: 'f-b' });

    it('[FR-4] AC-4.1: folderPath puts the case in that folder, creating what is missing, and the answer gives the old and new path', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree },
            { [`POST ${FOLDERS}`]: ok({ id: 'f-new', name: 'Archive' }), [`PUT ${CASES}/tc-1`]: ok(row({ folderId: 'f-new', currentVersionNumber: 4 })) }
        );

        const view = parse<{ updated: boolean; moved: { from: string[]; to: string[] }; foldersCreated: string[] }>(
            await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderPath: ['Leases', 'Archive'] })
        );

        expect(view.moved).toEqual({ from: ['Leases', 'Editor'], to: ['Leases', 'Archive'] });
        expect(view.foldersCreated).toEqual(['Archive']);
        expect(writes[0]).toEqual({ method: 'POST', path: FOLDERS, body: { name: 'Archive', parentFolderId: 'f-a' } });
        expect(writes[1]?.body).toEqual({ folderId: 'f-new', expectedVersionNumber: 3 });
    });

    it('[FR-4] AC-4.1: folderId moves the case to an existing folder of the project', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree },
            { [`PUT ${CASES}/tc-1`]: ok(row({ folderId: 'f-c' })) }
        );

        const view = parse<{ moved: { from: string[]; to: string[] } }>(
            await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderId: 'f-c' })
        );

        expect(view.moved).toEqual({ from: ['Leases', 'Editor'], to: ['Leases', 'Renewals'] });
        expect(writes).toHaveLength(1);
    });

    it('[FR-4] AC-4.2: naming the folder the case is already in changes nothing, creates no folder and sends nothing', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree }, {});

        const byPath = parse<{ updated: boolean; note: string }>(
            await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderPath: ['leases', 'EDITOR'] })
        );
        const byId = parse<{ updated: boolean }>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderId: 'f-b' }));

        expect(byPath.updated).toBe(false);
        expect(byId.updated).toBe(false);
        expect(writes).toEqual([]);
    });

    it('[FR-4] AC-4.3: folderPath with folderId is refused before any request', async () => {
        const { client, reads, writes } = fakeWriteClient({}, {});

        const out = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderPath: ['A'], folderId: 'f-a' }));

        expect(out.reason).toBe('invalid_arguments');
        expect([reads, writes]).toEqual([[], []]);
    });

    it('[FR-4] AC-4.3: a folderId that is not a folder of this project is refused before anything is sent', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree }, {});

        const out = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderId: 'f-elsewhere' }));

        expect(out.reason).toBe('invalid_arguments');
        expect(out.text).toContain('f-elsewhere');
        expect(writes).toEqual([]);
    });

    it('[FR-4] AC-4.4: a move never renames or moves an existing folder — only a missing one is ever created', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree },
            { [`PUT ${CASES}/tc-1`]: ok(row({ folderId: 'f-c' })) }
        );

        await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderPath: ['Leases', 'Renewals'] });

        expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([`PUT ${CASES}/tc-1`]);
    });

    it('[FR-4] a move can be the only thing asked for, and the failure of the save names the folders already made', async () => {
        const { client } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(here), [FOLDERS]: tree },
            { [`POST ${FOLDERS}`]: ok({ id: 'f-new', name: 'Archive' }), [`PUT ${CASES}/tc-1`]: refused(409, 'version conflict') }
        );

        const out = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', folderPath: ['Leases', 'Archive'] }));

        expect(out.text).toContain('Archive');
    });
});

/**
 * FR-5 (feature 135) — a step may be a reference to a shared step group. QC-Link returns a case's steps
 * expanded (`typedSteps`, each with `sourceSharedStepGroupId`) and never the stored reference, so a repeat is
 * decided by expanding the wanted steps locally.
 */
const SHARED = '/projects/p1/shared-steps';
const GA = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const GB = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const groupList = ok({ data: [
    { id: GA, name: 'Log in as Property Owner', description: null, stepCount: 2, usageCount: 1 },
    { id: GB, name: 'Log out', description: null, stepCount: 1, usageCount: 0 },
] });
const groupRead = (id: string, name: string, steps: Array<Record<string, unknown>>): ReturnType<typeof ok> =>
    ok({ data: { id, name, description: null, stepCount: steps.length, usageCount: 1, steps: steps.map((s, i) => ({ ordinal: i + 1, ...s })) } });
const LOGIN_STEPS = [{ action: 'Open login' }, { action: 'Submit' }];
const expandedLogin = LOGIN_STEPS.map((s, i) => ({ ordinal: i + 1, action: s.action, testData: null, expectedResult: null, sourceSharedStepGroupId: GA, readOnly: true }));

describe('FR-5: shared step references in create_test_case', () => {
    it('[FR-5] AC-5.1: a group then an inline step are sent in order as {sharedStepGroupId} then the inline step, and the answer lists the reference', async () => {
        const { client, writes, reads } = fakeWriteClient({ [SHARED]: groupList }, { [`POST ${CASES}`]: ok(row()) });

        const view = parse<{ created: boolean; sharedSteps: Array<{ position: number; name: string; id: string }> }>(
            await createTestCase.run(client, { projectId: 'p1', title: 'T', steps: [{ sharedStep: 'Log in as Property Owner' }, { action: 'See the dashboard' }] })
        );

        expect(view.created).toBe(true);
        expect(view.sharedSteps).toEqual([{ position: 1, name: 'Log in as Property Owner', id: GA }]);
        expect((writes[0]?.body as { steps: unknown[] }).steps).toEqual([{ sharedStepGroupId: GA }, { action: 'See the dashboard' }]);
        expect(reads.filter((r) => r.path === SHARED)).toHaveLength(1);
    });

    it('[FR-5] AC-5.1: a group id works as well as a name', async () => {
        const { client, writes } = fakeWriteClient({ [SHARED]: groupList }, { [`POST ${CASES}`]: ok(row()) });
        await createTestCase.run(client, { projectId: 'p1', title: 'T', steps: [{ sharedStep: GB }] });
        expect((writes[0]?.body as { steps: unknown[] }).steps).toEqual([{ sharedStepGroupId: GB }]);
    });

    it('[FR-5] AC-5.2: an unknown group refuses by name with the nearest groups before any folder or case is written', async () => {
        const { client, writes } = fakeWriteClient({ [SHARED]: groupList }, {});

        const r = refusalOf(await createTestCase.run(client, { projectId: 'p1', title: 'T', folderPath: ['A', 'B'], steps: [{ action: 'x' }, { sharedStep: 'Log ot' }] }));

        expect(r.text).toContain('Shared step "Log ot" does not exist in this project (steps[1])');
        expect(r.text).toContain('Nearest: Log out');
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.2: a refused group list stops the create as a refusal', async () => {
        const { client, writes } = fakeWriteClient({ [SHARED]: refused(404) }, {});
        expect(refusalOf(await createTestCase.run(client, { projectId: 'p1', title: 'T', steps: [{ sharedStep: 'x' }] })).reason).toBe('not_found');
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.3: a step with both action and sharedStep, or neither, or an unknown key, fails the schema naming the step', () => {
        const base = { projectId: 'p1', title: 'T' };
        const both = createTestCase.schema.safeParse({ ...base, steps: [{ action: 'a' }, { action: 'x', sharedStep: 'Log out' }] });
        expect(both.success).toBe(false);
        expect(!both.success && both.error.issues.map((i) => i.message).join(' ')).toContain('steps[1]: give either action (an inline step) or sharedStep (a shared step group), not both');
        const neither = createTestCase.schema.safeParse({ ...base, steps: [{ action: 'a' }, { testData: 'only' }] });
        expect(neither.success).toBe(false);
        expect(!neither.success && neither.error.issues.map((i) => i.message).join(' ')).toContain('steps[1]: give either action (an inline step) or sharedStep (a shared step group)');
        expect(createTestCase.schema.safeParse({ ...base, steps: [{ sharedStep: 'Log out', extra: 1 }] }).success).toBe(false);
        expect(createTestCase.schema.safeParse({ ...base, steps: [{ sharedStep: 'Log out' }, { action: 'a' }] }).success).toBe(true);
    });

    it('[FR-5] a case with inline steps only makes no shared-step request and sends the steps as before', async () => {
        const { client, writes, reads } = fakeWriteClient({}, { [`POST ${CASES}`]: ok(row()) });
        await createTestCase.run(client, { projectId: 'p1', title: 'T', steps: [{ action: 'Open', expectedResult: 'Opens' }] });
        expect(reads).toEqual([]);
        expect((writes[0]?.body as { steps: unknown[] }).steps).toEqual([{ action: 'Open', expectedResult: 'Opens' }]);
    });

    it('[FR-5] the shared step sentence is in both case tools\' descriptions', () => {
        for (const tool of [createTestCase, updateTestCase]) {
            expect(tool.description).toContain('A step may instead be {sharedStep: "<group name or id>"} to use a shared step group (find names with get_shared_steps)');
        }
    });
});

describe('FR-5: shared step references in update_test_case', () => {
    const marked = (over: Record<string, unknown> = {}): Record<string, unknown> => row({ typedSteps: [...expandedLogin, { ordinal: 3, action: 'See the dashboard', testData: null, expectedResult: null, sourceSharedStepGroupId: null, readOnly: false }], ...over });

    it('[FR-5] AC-5.4: repeating the same group then inline step is unchanged: no write, no new version', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(marked()), [SHARED]: groupList, [`${SHARED}/${GA}`]: groupRead(GA, 'Log in as Property Owner', LOGIN_STEPS) },
            {}
        );

        const view = parse<Changed>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ sharedStep: 'Log in as Property Owner' }, { action: 'See the dashboard' }] }));

        expect(view.updated).toBe(false);
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.5: inline copies of the group\'s steps replace the reference: steps changed, with a "replaced by copies" note naming the group', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(marked()), [SHARED]: groupList },
            { [`PUT ${CASES}/tc-1`]: ok(row({ currentVersionNumber: 4 })) }
        );

        const view = parse<Changed & { stepsNote: string }>(
            await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ action: 'Open login' }, { action: 'Submit' }, { action: 'See the dashboard' }] })
        );

        expect(view.updated).toBe(true);
        expect(view.changed).toContain('steps');
        expect(view.stepsNote).toBe('1 shared step reference(s) (Log in as Property Owner) were replaced by copies.');
        expect((writes[0]?.body as { steps: unknown[] }).steps).toEqual([{ action: 'Open login' }, { action: 'Submit' }, { action: 'See the dashboard' }]);
    });

    it('[FR-5] AC-5.5: a reference replacing copies of the same steps is a change, with a "copies were replaced by a reference" note', async () => {
        const copies = row({ typedSteps: LOGIN_STEPS.map((s, i) => ({ ordinal: i + 1, action: s.action, testData: null, expectedResult: null, sourceSharedStepGroupId: null, readOnly: false })) });
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(copies), [SHARED]: groupList, [`${SHARED}/${GA}`]: groupRead(GA, 'Log in as Property Owner', LOGIN_STEPS) },
            { [`PUT ${CASES}/tc-1`]: ok(row({ currentVersionNumber: 4 })) }
        );

        const view = parse<Changed & { stepsNote: string; sharedSteps: unknown[] }>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ sharedStep: GA }] }));

        expect(view.updated).toBe(true);
        expect(view.stepsNote).toBe('copies were replaced by a reference to "Log in as Property Owner".');
        expect(view.sharedSteps).toEqual([{ position: 1, name: 'Log in as Property Owner', id: GA }]);
        expect((writes[0]?.body as { steps: unknown[] }).steps).toEqual([{ sharedStepGroupId: GA }]);
    });

    it('[FR-5] AC-5.2: an unknown group refuses before any write and the case is not changed', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(row()), [SHARED]: groupList }, {});
        const r = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ sharedStep: 'Nope' }] }));
        expect(r.reason).toBe('not_found');
        expect(writes).toEqual([]);
    });

    it('[FR-5] a case with no marks and inline steps behaves as before: no shared step request at all', async () => {
        const { client, reads } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(row()) }, {});
        const view = parse<Changed>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', steps: [{ action: 'Open the lease', expectedResult: 'It opens' }] }));
        expect(view.updated).toBe(false);
        expect(reads.every((r) => !r.path.includes('shared-steps'))).toBe(true);
    });
});

/**
 * Feature 136 FR-6 — `automationLinks` on create and update: the case is written first, a link that cannot be
 * made is reported on the case and never fails it (T-4), links are only added (AC-6.4), and a call without the
 * argument is exactly what it was (AC-6.7). Link shapes mirror `AutomationLinkService.toView`.
 */
const REPOS_136 = '/projects/p1/automation/repositories';
const reposOk = ok({ success: true, data: [{ id: 'r-1', slug: 'example-playwright' }] });
const linkRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'l-1',
    testCaseId: 'tc-1',
    automationRepositoryId: 'r-1',
    repositorySlug: 'example-playwright',
    caseId: 'TC-PO-EXP-0015',
    verificationState: 'unverified',
    staleReason: null,
    supersededBy: null,
    resolvedPath: null,
    lastVerifiedAt: null,
    ...over,
});
const LINKS_TC1 = `${CASES}/tc-1/automation-links`;
const WANT = [{ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015' }];

interface WithLinks {
    created?: boolean;
    updated?: boolean;
    links?: Array<{ repo: string; caseId: string; outcome: string; reason?: string; linkId?: string }>;
    warnings?: Array<{ code: string }>;
    case?: { id: string; key: string };
    note?: string;
}

describe('[136 FR-6] create_test_case with automationLinks', () => {
    it('[AC-6.1] the case is created, then the link made, and the result lists it', async () => {
        const { client, writes } = fakeWriteClient(
            { [REPOS_136]: reposOk },
            { [`POST ${CASES}`]: ok(row({ automationStatus: 'automated' })), [`POST ${LINKS_TC1}`]: ok({ data: linkRow() }) }
        );
        const view = parse<WithLinks>(await createTestCase.run(client, { projectId: 'p1', title: 'Renewal offer is shown', automationStatus: 'automated', automationLinks: WANT }));
        expect(view.created).toBe(true);
        expect(view.links).toEqual([expect.objectContaining({ repo: 'example-playwright', caseId: 'TC-PO-EXP-0015', outcome: 'linked', linkId: 'l-1' })]);
        expect(view.warnings).toEqual([]);
        expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST ${CASES}`, `POST ${LINKS_TC1}`]);
        expect(writes[1]?.body).toEqual({ repositorySlug: 'example-playwright', caseId: 'TC-PO-EXP-0015' });
        // the case body does not carry the links, and automationStatus is exactly what the caller said (T-5)
        expect(writes[0]?.body).not.toHaveProperty('automationLinks');
        expect((writes[0]?.body as Record<string, unknown>).automationStatus).toBe('automated');
    });

    it('[AC-6.2] a link QC-Link refuses leaves the case created, with the reason on that link', async () => {
        const { client } = fakeWriteClient({ [REPOS_136]: reposOk }, { [`POST ${CASES}`]: ok(row()), [`POST ${LINKS_TC1}`]: refused(403) });
        const view = parse<WithLinks>(await createTestCase.run(client, { projectId: 'p1', title: 'x', automationLinks: WANT }));
        expect(view.created).toBe(true);
        expect(view.links?.[0]?.outcome).toBe('not_linked');
        expect(view.links?.[0]?.reason).toContain('refused');
    });

    it('[AC-6.3] an id off the rule and an unregistered slug are reported before the case is written; the case is still created and no link is attempted', async () => {
        const { client, writes } = fakeWriteClient({ [REPOS_136]: reposOk }, { [`POST ${CASES}`]: ok(row()) });
        const view = parse<WithLinks>(
            await createTestCase.run(client, {
                projectId: 'p1',
                title: 'x',
                automationLinks: [
                    { repo: 'example-playwright', caseId: 'TC-FIN-PLACEPAY-030' },
                    { repo: 'in-playwright-mock', caseId: 'TC-EXP-0020' },
                ],
            })
        );
        expect(view.created).toBe(true);
        expect(view.links?.map((l) => l.outcome)).toEqual(['not_linked', 'not_linked']);
        expect(view.links?.[0]?.reason).toContain('exactly four digits');
        expect(view.links?.[1]?.reason).toContain('not a registered automation repository');
        expect(writes.map((w) => w.path)).toEqual([CASES]);
    });

    it('[T-4] when the project\'s repositories cannot be read the case is still created and the links say why they were not made', async () => {
        const { client } = fakeWriteClient({ [REPOS_136]: refused(404) }, { [`POST ${CASES}`]: ok(row()) });
        const view = parse<WithLinks>(await createTestCase.run(client, { projectId: 'p1', title: 'x', automationLinks: WANT }));
        expect(view.created).toBe(true);
        expect(view.links?.[0]?.reason).toContain('could not be read');
    });

    it('[AC-7.1] a case created as automated with a refused link carries the automated_without_link warning — and its status is not changed', async () => {
        const { client, writes } = fakeWriteClient({ [REPOS_136]: reposOk }, { [`POST ${CASES}`]: ok(row({ automationStatus: 'automated' })), [`POST ${LINKS_TC1}`]: refused(403) });
        const view = parse<WithLinks>(await createTestCase.run(client, { projectId: 'p1', title: 'x', automationStatus: 'automated', automationLinks: WANT }));
        expect(view.warnings?.map((w) => w.code)).toEqual(['automated_without_link']);
        expect(writes.every((w) => w.method === 'POST')).toBe(true);
    });

    it('[AC-6.7] without automationLinks nothing is read for links, nothing is added to the answer, and the call is unchanged', async () => {
        const { client, reads, writes } = fakeWriteClient({}, { [`POST ${CASES}`]: ok(row()) });
        const view = parse<WithLinks>(await createTestCase.run(client, { projectId: 'p1', title: 'x' }));
        expect(reads).toHaveLength(0);
        expect(writes).toHaveLength(1);
        expect(view).not.toHaveProperty('links');
        expect(view).not.toHaveProperty('warnings');
    });

    it('[AC-6.6] a sourceId that already exists creates nothing but still ensures the links, once, on the case that exists', async () => {
        const { client, writes } = fakeWriteClient(
            {
                [REPOS_136]: reposOk,
                [CASES]: ok({ data: [{ id: 'tc-1', key: 'ECOM-1', title: 'x', labels: ['source:TC-ACH-001'], isDeleted: false }], total: 1 }),
                [LINKS_TC1]: ok({ data: [linkRow({ verificationState: 'valid' })] }),
            },
            {}
        );
        const view = parse<WithLinks & { alreadyExists?: boolean }>(await createTestCase.run(client, { projectId: 'p1', title: 'x', sourceId: 'TC-ACH-001', automationLinks: WANT }));
        expect(view.alreadyExists).toBe(true);
        expect(view.links?.[0]?.outcome).toBe('unchanged');
        expect(writes).toHaveLength(0);
    });
});

describe('[136 FR-6] update_test_case with automationLinks', () => {
    const CASE_ROW = row({ id: 'tc-1', automationStatus: 'automated' });
    const reads = (links: unknown[]): Record<string, QcLinkResult<unknown>> => ({ [`${CASES}/tc-1`]: ok(CASE_ROW), [REPOS_136]: reposOk, [LINKS_TC1]: ok({ data: links }) });

    it('[AC-6.4] adds the named link and never removes one it was not told about; the case is untouched when only links are named', async () => {
        const { client, writes } = fakeWriteClient(reads([linkRow({ id: 'l-0', caseId: 'TC-PO-EXP-0001', verificationState: 'valid' })]), { [`POST ${LINKS_TC1}`]: ok({ data: linkRow() }) });
        const view = parse<WithLinks>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', automationLinks: WANT }));
        expect(view.updated).toBe(false);
        expect(view.links).toEqual([expect.objectContaining({ caseId: 'TC-PO-EXP-0015', outcome: 'linked' })]);
        expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST ${LINKS_TC1}`]);
    });

    it('[AC-6.6] a link already there is unchanged and nothing is written', async () => {
        const { client, writes } = fakeWriteClient(reads([linkRow({ verificationState: 'valid' })]), {});
        const view = parse<WithLinks>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', automationLinks: WANT }));
        expect(view.links?.[0]?.outcome).toBe('unchanged');
        expect(writes).toHaveLength(0);
    });

    it('a field change and a link together: the case is written first, then the link', async () => {
        const { client, writes } = fakeWriteClient(reads([]), { [`PUT ${CASES}/tc-1`]: ok(row({ id: 'tc-1', priority: 'low' })), [`POST ${LINKS_TC1}`]: ok({ data: linkRow() }) });
        const view = parse<WithLinks>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', priority: 'low', automationLinks: WANT }));
        expect(view.updated).toBe(true);
        expect(view.links?.[0]?.outcome).toBe('linked');
        expect(writes.map((w) => w.method)).toEqual(['PUT', 'POST']);
    });

    it('[T-4] a refused link does not undo or fail the case update', async () => {
        const { client } = fakeWriteClient(reads([]), { [`PUT ${CASES}/tc-1`]: ok(row({ id: 'tc-1', priority: 'low' })), [`POST ${LINKS_TC1}`]: refused(403) });
        const view = parse<WithLinks>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', priority: 'low', automationLinks: WANT }));
        expect(view.updated).toBe(true);
        expect(view.links?.[0]?.outcome).toBe('not_linked');
    });

    it('[AC-6.7] without automationLinks an update reads no links and adds nothing to the answer', async () => {
        const { client, reads: made } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(CASE_ROW) }, { [`PUT ${CASES}/tc-1`]: ok(row({ id: 'tc-1', priority: 'low' })) });
        const view = parse<WithLinks>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', priority: 'low' }));
        expect(made.map((c) => c.path)).toEqual([`${CASES}/tc-1`]);
        expect(view).not.toHaveProperty('links');
    });
});
