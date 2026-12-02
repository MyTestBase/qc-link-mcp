import { describe, it, expect } from 'vitest';
import { listTestFolders, listTestCases, getTestCase } from './testCases.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';

/**
 * FR-5 — test folders and test cases, against the shapes `qc-link-backend` sends:
 *
 * - folders: a **bare array** of every folder in the project (`testFolder.service.ts#getFolders`),
 *   each carrying `parentFolderId` — not paged
 * - cases:   `{ data: TestCase[], total, page, limit, totalPages }` (`testCase.service.ts#getTestCases`);
 *   `folderId` is expanded to the folder's descendants **by QC-Link**
 * - one case: the row plus `typedSteps` (feature 109). Its legacy `steps` field is a newline-joined
 *   string that QC-Link's backend bug #155 renders as blank lines for structured steps — so it cannot
 *   be the source of the steps.
 */
const testCase = (n: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `tc-${n}`,
    key: `ECOM-${n}`,
    title: `Case ${n}`,
    name: `Case ${n}`,
    priority: 'high',
    status: 'active',
    owner: { firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@example.com' },
    folder: { id: 'f-2', name: 'Checkout' },
    ...extra,
});

/** The reads `get_test_case` and the list make beside the case itself (131): folder tree, field definitions, issues. */
const folderTree = ok([
    { id: 'f-1', name: 'Web', parentFolderId: null },
    { id: 'f-2', name: 'Checkout', parentFolderId: 'f-1' },
]);
const sideReads = {
    '/projects/p1/test-folders': folderTree,
    '/projects/p1/custom-fields': ok([]),
    '/issues': ok({ data: [], meta: { total: 0 } }),
};

describe('FR-5: test folders and test cases', () => {
    it('[FR-5] AC-5.1 / FC-MCP-21: the folder tree carries each folder\'s parent', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-folders': ok([
                { id: 'f-1', name: 'Web', parentFolderId: null, childFolders: [{ id: 'f-2' }] },
                { id: 'f-2', name: 'Checkout', parentFolderId: 'f-1', childFolders: [] },
            ]),
        });

        const page = parse<{ items: Array<Record<string, unknown>>; total: number }>(
            await listTestFolders.run(client, { projectId: 'p1' })
        );

        expect(calls[0]?.path).toBe('/projects/p1/test-folders');
        expect(page.items).toEqual([
            { id: 'f-1', name: 'Web' },
            { id: 'f-2', name: 'Checkout', parentId: 'f-1' },
        ]);
        expect(page.total).toBe(2);
    });

    it('[FR-5] AC-5.1 / FR-10: a large folder tree is paged here, because QC-Link returns it whole', async () => {
        const folders = Array.from({ length: 30 }, (_, i) => ({ id: `f-${i + 1}`, name: `Folder ${i + 1}`, parentFolderId: null }));
        const { client } = fakeClient({ '/projects/p1/test-folders': ok(folders) });

        const first = parse<{ items: unknown[]; total: number; hasMore: boolean }>(
            await listTestFolders.run(client, { projectId: 'p1' })
        );
        const second = parse<{ items: Array<{ id: string }>; hasMore: boolean }>(
            await listTestFolders.run(client, { projectId: 'p1', page: 2 })
        );

        expect(first.items).toHaveLength(25);
        expect(first.total).toBe(30);
        expect(first.hasMore).toBe(true);
        expect(second.items.map((folder) => folder.id)).toEqual(['f-26', 'f-27', 'f-28', 'f-29', 'f-30']);
        expect(second.hasMore).toBe(false);
    });

    it('[FR-5] AC-5.2 / FC-MCP-22: a folder filter is sent to QC-Link, which includes descendant folders', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-cases': ok({ data: [testCase(1)], total: 1, page: 1, limit: 25, totalPages: 1 }),
            '/projects/p1/test-folders': folderTree,
        });

        await listTestCases.run(client, { projectId: 'p1', folderId: 'f-1', status: 'active', priority: 'high', search: 'login' });

        // Pushed down, not filtered here: QC-Link expands `folderId` to the folder's sub-tree
        // (getDescendantFolderIds), which a local filter on `folder.id` would miss.
        expect(calls[0]).toEqual({
            path: '/projects/p1/test-cases',
            query: { page: 1, limit: 25, folderId: 'f-1', status: 'active', priority: 'high', search: 'login' },
        });
    });

    it('[FR-5] AC-5.2 / FC-MCP-22: each case carries identifier, title, priority, status and owner', async () => {
        const { client } = fakeClient({
            '/projects/p1/test-cases': ok({ data: [testCase(1)], total: 1, page: 1, limit: 25, totalPages: 1 }),
            '/projects/p1/test-folders': folderTree,
        });

        const page = parse<{ items: Array<Record<string, unknown>> }>(await listTestCases.run(client, { projectId: 'p1' }));

        expect(page.items[0]).toEqual({
            id: 'tc-1',
            key: 'ECOM-1',
            title: 'Case 1',
            priority: 'high',
            status: 'active',
            owner: 'Ravi Kumar',
            folderId: 'f-2',
            folderPath: ['Web', 'Checkout'],
            labels: [],
        });
    });

    it('[FR-5] FR-10 / FC-MCP-48: a case list longer than a page reports QC-Link\'s total', async () => {
        const { client } = fakeClient({
            '/projects/p1/test-cases': ok({
                data: Array.from({ length: 25 }, (_, i) => testCase(i + 1)),
                total: 140,
                page: 1,
                limit: 25,
                totalPages: 6,
            }),
            '/projects/p1/test-folders': folderTree,
        });

        const page = parse<{ total: number; hasMore: boolean }>(await listTestCases.run(client, { projectId: 'p1' }));

        expect(page.total).toBe(140);
        expect(page.hasMore).toBe(true);
    });

    it('[FR-5] AC-5.3 / FC-MCP-23: one case returns its steps in order, with action and expected result', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-cases/tc-1': ok({
                ...testCase(1),
                description: 'Checks that login works',
                // What QC-Link really sends for a structured case: bug #155 blanks the legacy field.
                steps: '\n',
                typedSteps: [
                    { ordinal: 1, action: 'Open the login page', testData: null, expectedResult: 'The form is shown', sourceSharedStepGroupId: null, readOnly: false },
                    { ordinal: 2, action: 'Submit valid credentials', testData: 'user / pass', expectedResult: 'The dashboard opens', sourceSharedStepGroupId: null, readOnly: false },
                ],
                requirements: [{ id: 'req-1', title: 'Users can log in', status: 'approved', priority: 'P1' }],
            }),
            ...sideReads,
        });

        const detail = parse<{ steps: Array<Record<string, unknown>>; coversRequirements: Array<Record<string, unknown>> }>(
            await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' })
        );

        expect(calls[0]?.path).toBe('/projects/p1/test-cases/tc-1');
        expect(detail.steps).toEqual([
            { step: 1, action: 'Open the login page', expectedResult: 'The form is shown' },
            { step: 2, action: 'Submit valid credentials', testData: 'user / pass', expectedResult: 'The dashboard opens' },
        ]);
        expect(detail.coversRequirements).toEqual([
            { id: 'req-1', title: 'Users can log in', status: 'approved', priority: 'P1' },
        ]);
    });

    it('[FR-5] AC-5.3: a case from before typed steps still reads its steps from the legacy field', async () => {
        const { client } = fakeClient({
            '/projects/p1/test-cases/tc-9': ok({ ...testCase(9), steps: 'Open the app\nTap sign in\n' }),
            ...sideReads,
        });

        const detail = parse<{ steps: Array<Record<string, unknown>> }>(
            await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-9' })
        );

        expect(detail.steps).toEqual([
            { step: 1, action: 'Open the app' },
            { step: 2, action: 'Tap sign in' },
        ]);
    });

    it('[FR-5] AC-5.4 / FC-MCP-24: a deleted or invisible case is a refusal, not an empty case', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases/tc-gone': refused(404, 'Test case not found') });

        const text = refusalOf(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-gone' })).text;

        expect(text).toContain('not_found');
        expect(text).toContain('not an empty result');
    });

    it('[FR-5] a refused folder tree is a refusal, not an empty tree', async () => {
        const { client } = fakeClient({ '/projects/p1/test-folders': refused(403) });

        const text = refusalOf(await listTestFolders.run(client, { projectId: 'p1' })).text;

        expect(text).toContain('refused');
        expect(text).not.toMatch(/"items"/);
    });

    it('[FR-5] AC-5.5 / FC-MCP-66: a case is read by its key, which is encoded into the path', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/test-cases/by-key/ECOM-142': ok(testCase(1)), ...sideReads });

        const detail = parse<{ key: string }>(await getTestCase.run(client, { projectId: 'p1', key: 'ECOM-142' }));

        expect(calls[0]?.path).toBe('/projects/p1/test-cases/by-key/ECOM-142');
        expect(detail.key).toBe('ECOM-1');
    });

    it('[FR-5] AC-5.5 / FC-MCP-66: a key cannot escape its path segment', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/test-cases/by-key/..%2Fx': refused(404) });

        await getTestCase.run(client, { projectId: 'p1', key: '../x' });

        expect(calls[0]?.path).toBe('/projects/p1/test-cases/by-key/..%2Fx');
    });

    it('[FR-5] AC-5.5 / FC-MCP-66: both a key and an id, or neither, is refused without asking QC-Link', async () => {
        const { client, calls } = fakeClient({});

        const both = refusalOf(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', key: 'ECOM-1' }));
        const neither = refusalOf(await getTestCase.run(client, { projectId: 'p1' }));

        expect(both.reason).toBe('invalid_arguments');
        expect(neither.reason).toBe('invalid_arguments');
        expect(calls).toEqual([]);
    });

    it('[FR-5] AC-5.5 / FC-MCP-66: on a QC-Link older than 2.9 the key form is refused by name, not sent', async () => {
        const { client, calls } = fakeClient({}, '2.8');

        const text = refusalOf(await getTestCase.run(client, { projectId: 'p1', key: 'ECOM-142' })).text;

        expect(text).toContain('cannot read a test case by its key');
        expect(text).toContain('2.9');
        expect(calls).toEqual([]);
    });

    it('[FR-5] AC-5.5: a key QC-Link does not know is a refusal, not an empty case', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases/by-key/NOPE-1': refused(404, 'Test case not found') });

        expect(refusalOf(await getTestCase.run(client, { projectId: 'p1', key: 'NOPE-1' })).text).toContain('not_found');
    });

    it('[FR-5] AC-5.6 / FC-MCP-67: hideDeprecated is sent only when asked for', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/test-cases': ok({ data: [testCase(1)], total: 1 }), '/projects/p1/test-folders': folderTree });

        await listTestCases.run(client, { projectId: 'p1', hideDeprecated: true });
        await listTestCases.run(client, { projectId: 'p1' });
        await listTestCases.run(client, { projectId: 'p1', hideDeprecated: false });

        expect(calls.filter((c) => c.path.endsWith('/test-cases')).map((c) => c.query.hideDeprecated)).toEqual(['true', undefined, undefined]);
    });

    it('[FR-5] AC-5.6 / FC-MCP-67: on a QC-Link older than 2.18 the filter is refused by name, never answered unfiltered', async () => {
        const { client, calls } = fakeClient({}, '2.17');

        const text = refusalOf(await listTestCases.run(client, { projectId: 'p1', hideDeprecated: true })).text;

        expect(text).toContain('cannot leave out deprecated test cases');
        expect(text).toContain('2.18');
        expect(calls).toEqual([]);
    });

    it('[FR-5] AC-5.6: a QC-Link older than 2.18 still lists cases when the filter is not asked for', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases': ok({ data: [testCase(1)], total: 1 }), '/projects/p1/test-folders': folderTree }, '2.17');

        expect(parse<{ items: unknown[] }>(await listTestCases.run(client, { projectId: 'p1' })).items).toHaveLength(1);
    });
});

/**
 * Feature 131 — what a case read and a case list show, against the shapes `qc-link-backend` sends:
 * a case row has `labels` (an array; the source ID is the `source:` label), `preconditions`,
 * `automationStatus`, `currentVersionNumber`, `folderId` and `customProperties` keyed by `fieldKey`;
 * the folder tree is a bare array with `parentFolderId`; an issue row lists its `testCases`.
 */
const fullCase = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...testCase(1),
    folderId: 'f-2',
    description: 'Checks lease editing',
    preconditions: 'A signed-in landlord',
    labels: ['source:TC-POA-LED-001', 'persona:landlord', 'smoke'],
    automationStatus: 'automated',
    automationStatusReason: 'Covered by lease.spec.ts',
    currentVersionNumber: 4,
    customProperties: { persona: 'Landlord', retired_key: 'x' },
    ...extra,
});
const fieldDefs = ok([
    { id: 'cf-1', fieldName: 'Persona', fieldKey: 'persona', fieldType: 'select', options: ['Landlord'] },
]);
const caseRoutes = (row: Record<string, unknown>, issues: ReturnType<typeof ok> = ok({ data: [], meta: { total: 0 } })): Record<string, ReturnType<typeof ok>> => ({
    '/projects/p1/test-cases/tc-1': ok(row),
    '/projects/p1/test-folders': folderTree,
    '/projects/p1/custom-fields': fieldDefs,
    '/issues': issues,
});

describe('FR-1 (131): a case is read as its author wrote it', () => {
    it('[FR-1] AC-1.1: returns source ID, labels without the source label, preconditions, automation, folder path and version', async () => {
        const { client } = fakeClient(caseRoutes(fullCase()));

        const detail = parse<Record<string, unknown>>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail).toMatchObject({
            sourceId: 'TC-POA-LED-001',
            labels: ['persona:landlord', 'smoke'],
            preconditions: 'A signed-in landlord',
            description: 'Checks lease editing',
            automationStatus: 'automated',
            automationStatusReason: 'Covered by lease.spec.ts',
            folderId: 'f-2',
            folderPath: ['Web', 'Checkout'],
            versionNumber: 4,
        });
    });

    it('[FR-1] AC-1.2: a case with no source ID, labels or preconditions has those fields empty, not left out', async () => {
        const bare = { ...testCase(1), folderId: 'f-2' };
        const { client } = fakeClient(caseRoutes(bare));

        const detail = parse<Record<string, unknown>>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail).toHaveProperty('sourceId', null);
        expect(detail).toHaveProperty('preconditions', null);
        expect(detail).toHaveProperty('automationStatus', null);
        expect(detail.labels).toEqual([]);
    });

    it('[FR-1] AC-1.3: custom values are shown by field name; a value whose field is not defined stays under its stored key', async () => {
        const { client, calls } = fakeClient(caseRoutes(fullCase()));

        const detail = parse<Record<string, unknown>>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail.customProperties).toEqual({ Persona: 'Landlord' });
        expect(detail.unknownCustomProperties).toEqual({ retired_key: 'x' });
        // Retired fields are still named: all definitions are asked for, not only the active ones.
        expect(calls.find((c) => c.path === '/projects/p1/custom-fields')?.query).toEqual({ entityType: 'test_case', activeOnly: 'false' });
    });

    it('[FR-1] AC-1.4: the issues that list the case are returned, found from the issue rows', async () => {
        const issues = ok({
            data: [
                { id: 'i-1', issueNumber: 7, title: 'Lease save fails', status: { name: 'Open', category: 'new' }, testCases: [{ id: 'tc-1' }] },
                { id: 'i-2', issueNumber: 8, title: 'Unrelated', status: { name: 'Open', category: 'new' }, testCases: [{ id: 'tc-2' }] },
            ],
            meta: { total: 2 },
        });
        const { client } = fakeClient(caseRoutes(fullCase(), issues));

        const detail = parse<{ linkedIssues: Array<Record<string, unknown>>; linkedIssuesNote?: string }>(
            await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' })
        );

        expect(detail.linkedIssues.map((i) => i.id)).toEqual(['i-1']);
        expect(detail.linkedIssuesNote).toBeUndefined();
    });

    it('[FR-1] AC-1.4: when the project has more issues than the scan covers, the answer says the list may be incomplete', async () => {
        const page = { data: Array.from({ length: 100 }, (_, i) => ({ id: `i-${i}`, testCases: [] })), meta: { total: 900 } };
        const { client } = fakeClient(caseRoutes(fullCase(), ok(page)));

        const detail = parse<{ linkedIssuesNote?: string }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail.linkedIssuesNote).toContain('500');
    });

    it('[FR-1] AC-1.5: a case QC-Link refuses or does not know is a refusal, and nothing else is read', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/test-cases/tc-x': refused(404, 'Test case not found') });

        const out = refusalOf(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-x' }));

        expect(out.text).toContain('not_found');
        expect(calls).toHaveLength(1);
    });

    it('[FR-1] a refused folder tree, field list or issue list is a refusal, not a case with the part quietly missing', async () => {
        for (const broken of ['/projects/p1/test-folders', '/projects/p1/custom-fields', '/issues']) {
            const { client } = fakeClient({ ...caseRoutes(fullCase()), [broken]: refused(403) });
            expect(refusalOf(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' })).text).toContain('refused');
        }
    });
});

describe('FR-3 (131): a case is read by its source ID', () => {
    const rows = (...labelSets: string[][]): ReturnType<typeof ok> =>
        ok({ data: labelSets.map((labels, i) => ({ id: `tc-${i + 1}`, key: `K-${i + 1}`, title: 't', labels })), total: labelSets.length });

    it('[FR-3] AC-3.1: exactly one of id, key or source ID is accepted', async () => {
        const { client, calls } = fakeClient({});

        expect(refusalOf(await getTestCase.run(client, { projectId: 'p1', sourceId: 'A-1', key: 'K-1' })).reason).toBe('invalid_arguments');
        expect(refusalOf(await getTestCase.run(client, { projectId: 'p1' })).reason).toBe('invalid_arguments');
        expect(calls).toEqual([]);
    });

    it('[FR-3] AC-3.1: a source ID resolves through the label filter, then the case is read by id', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-cases': rows(['source:TC-POA-LED-001'], ['source:TC-POA-LED-0010']),
            ...caseRoutes(fullCase()),
        });

        const detail = parse<{ sourceId: string }>(await getTestCase.run(client, { projectId: 'p1', sourceId: 'TC-POA-LED-001' }));

        expect(calls[0]?.query).toMatchObject({ labels: 'source:TC-POA-LED-001' });
        expect(calls.some((c) => c.path === '/projects/p1/test-cases/tc-1')).toBe(true);
        expect(detail.sourceId).toBe('TC-POA-LED-001');
    });

    it('[FR-3] AC-3.2: a source ID no case holds is not found, naming it; the substring neighbour does not count', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases': rows(['source:TC-1-LONGER']) });

        const out = refusalOf(await getTestCase.run(client, { projectId: 'p1', sourceId: 'TC-1' }));

        expect(out.reason).toBe('not_found');
        expect(out.text).toContain('TC-1');
    });

    it('[FR-3] AC-3.2: a source ID two cases hold is reported ambiguous, naming each key', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases': rows(['source:TC-1'], ['source:TC-1']) });

        const out = refusalOf(await getTestCase.run(client, { projectId: 'p1', sourceId: 'TC-1' }));

        expect(out.text).toContain('K-1');
        expect(out.text).toContain('K-2');
        expect(out.text).toContain('2 cases');
    });
});

describe('FR-2 (131): cases are found by source ID or label', () => {
    const row = (n: number, labels: string[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({
        id: `tc-${n}`, key: `K-${n}`, title: `Case ${n}`, labels, folderId: 'f-2', ...extra,
    });
    const listRoute = (...rows: Array<Record<string, unknown>>): Record<string, ReturnType<typeof ok>> => ({
        '/projects/p1/test-cases': ok({ data: rows, total: rows.length }),
        '/projects/p1/test-folders': folderTree,
    });

    it('[FR-2] AC-2.1: sourceId returns only the exact match, though QC-Link\'s label filter matches substrings', async () => {
        const { client, calls } = fakeClient(listRoute(row(1, ['source:TC-POA-LED-1']), row(2, ['source:TC-POA-LED-10']), row(3, ['xsource:TC-POA-LED-1'])));

        const page = parse<{ items: Array<{ id: string }> }>(await listTestCases.run(client, { projectId: 'p1', sourceId: 'TC-POA-LED-1' }));

        expect(page.items.map((i) => i.id)).toEqual(['tc-1']);
        expect(calls[0]?.query).toMatchObject({ labels: 'source:TC-POA-LED-1' });
    });

    it('[FR-2] AC-2.1: sourceIdPrefix returns cases whose source ID starts with it, and not one that holds it elsewhere', async () => {
        const { client } = fakeClient(listRoute(row(1, ['source:TC-POA-LED-001']), row(2, ['source:TC-POA-LEDGER-1']), row(3, ['my-source:TC-POA-LED-3'])));

        const page = parse<{ items: Array<{ id: string }> }>(await listTestCases.run(client, { projectId: 'p1', sourceIdPrefix: 'TC-POA-LED' }));

        expect(page.items.map((i) => i.id)).toEqual(['tc-1', 'tc-2']);
    });

    it('[FR-2] AC-2.2: label returns cases holding exactly that label, not a longer one that contains it', async () => {
        const { client } = fakeClient(listRoute(row(1, ['smoke']), row(2, ['smoke-extended']), row(3, ['a', 'smoke'])));

        const page = parse<{ items: Array<{ id: string }> }>(await listTestCases.run(client, { projectId: 'p1', label: 'smoke' }));

        expect(page.items.map((i) => i.id)).toEqual(['tc-1', 'tc-3']);
    });

    it('[FR-2] AC-2.3 / AC-2.7: every row carries source ID, labels, folder id and full folder path', async () => {
        const { client } = fakeClient(listRoute(row(1, ['source:A-1', 'smoke'])));

        const page = parse<{ items: Array<Record<string, unknown>> }>(await listTestCases.run(client, { projectId: 'p1', label: 'smoke' }));

        expect(page.items[0]).toMatchObject({ sourceId: 'A-1', labels: ['smoke'], folderId: 'f-2', folderPath: ['Web', 'Checkout'] });
    });

    it('[FR-2] AC-2.7: two folders with the same name under different parents get different paths', async () => {
        const tree = ok([
            { id: 'a', name: 'Web', parentFolderId: null },
            { id: 'b', name: 'Admin', parentFolderId: null },
            { id: 'r1', name: 'Reports', parentFolderId: 'a' },
            { id: 'r2', name: 'Reports', parentFolderId: 'b' },
        ]);
        const { client } = fakeClient({
            '/projects/p1/test-cases': ok({ data: [row(1, [], { folderId: 'r1' }), row(2, [], { folderId: 'r2' })], total: 2 }),
            '/projects/p1/test-folders': tree,
        });

        const page = parse<{ items: Array<{ folderPath: string[] }> }>(await listTestCases.run(client, { projectId: 'p1' }));

        expect(page.items.map((i) => i.folderPath)).toEqual([['Web', 'Reports'], ['Admin', 'Reports']]);
    });

    it('[FR-2] AC-2.4: when the scan stops before the project\'s end the answer says so and how many it checked', async () => {
        const { client } = fakeClient({
            '/projects/p1/test-cases': ok({ data: Array.from({ length: 100 }, (_, i) => row(i, ['unrelated'])), total: 5000 }),
            '/projects/p1/test-folders': folderTree,
        });

        const page = parse<{ more: string; scan: { checked: number; complete: boolean } }>(await listTestCases.run(client, { projectId: 'p1', sourceIdPrefix: 'TC-' }));

        expect(page.scan).toEqual({ checked: 1000, complete: false });
        expect(page.more).toContain('stopped after checking 1000');
    });

    it('[FR-2] AC-2.5: the matcher combines with the folder, status and priority filters and pages over confirmed matches', async () => {
        const { client, calls } = fakeClient(listRoute(...Array.from({ length: 30 }, (_, i) => row(i + 1, [`source:TC-${i + 1}`]))));

        const page = parse<{ items: unknown[]; total: number; hasMore: boolean }>(
            await listTestCases.run(client, { projectId: 'p1', sourceIdPrefix: 'TC-', folderId: 'f-1', status: 'ready', priority: 'high', pageSize: 10, page: 2 })
        );

        expect(calls[0]?.query).toMatchObject({ labels: 'source:TC-', folderId: 'f-1', status: 'ready', priority: 'high' });
        expect(page.items).toHaveLength(10);
        expect(page.total).toBe(30);
        expect(page.hasMore).toBe(true);
    });

    it('[FR-2] AC-2.5: more than one of sourceId, sourceIdPrefix and label is refused without asking QC-Link', async () => {
        const { client, calls } = fakeClient({});

        const out = refusalOf(await listTestCases.run(client, { projectId: 'p1', sourceId: 'A', label: 'b' }));

        expect(out.reason).toBe('invalid_arguments');
        expect(calls).toEqual([]);
    });

    it('[FR-2] AC-2.6: the description says search covers titles only and names the source filters', () => {
        expect(listTestCases.description).toMatch(/TITLES ONLY/);
        expect(listTestCases.description).toContain('sourceIdPrefix');
    });

    it('[FR-2] a refused list is a refusal, not an empty match', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases': refused(403) });

        expect(refusalOf(await listTestCases.run(client, { projectId: 'p1', sourceId: 'A' })).text).toContain('refused');
    });
});

/**
 * FR-6 (feature 135) — `get_test_case` marks the steps that come from a shared step group with `{id, name}`
 * (QC-Link's `typedSteps[].sourceSharedStepGroupId`); inline steps carry no mark.
 */
describe('FR-6: get_test_case marks shared step steps', () => {
    const GA = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
    const groups = ok({ data: [{ id: GA, name: 'Log in as Property Owner', description: null, stepCount: 2, usageCount: 1 }] });
    const typed = [
        { ordinal: 1, action: 'Open login', testData: null, expectedResult: null, sourceSharedStepGroupId: GA, readOnly: true },
        { ordinal: 2, action: 'Submit', testData: null, expectedResult: 'In', sourceSharedStepGroupId: GA, readOnly: true },
        { ordinal: 3, action: 'See the dashboard', testData: null, expectedResult: null, sourceSharedStepGroupId: null, readOnly: false },
    ];

    it('[FR-6] AC-6.1 / AC-6.2: group steps carry {id, name}, the inline step carries none, and all stay expanded in order', async () => {
        const { client, calls } = fakeClient({ '/projects/p1/test-cases/tc-1': ok(testCase(1, { typedSteps: typed })), '/projects/p1/shared-steps': groups, ...sideReads });

        const detail = parse<{ steps: Array<Record<string, unknown>> }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail.steps.map((s) => s.action)).toEqual(['Open login', 'Submit', 'See the dashboard']);
        expect(detail.steps[0]?.sharedStep).toEqual({ id: GA, name: 'Log in as Property Owner' });
        expect(detail.steps[1]?.sharedStep).toEqual({ id: GA, name: 'Log in as Property Owner' });
        expect(detail.steps[2]).not.toHaveProperty('sharedStep');
        expect(calls.filter((c) => c.path === '/projects/p1/shared-steps')).toHaveLength(1);
    });

    it('[FR-6] AC-6.3: a case with no group steps reads exactly as before and makes no shared step request', async () => {
        const { client, calls } = fakeClient({
            '/projects/p1/test-cases/tc-1': ok(testCase(1, { typedSteps: [{ ordinal: 1, action: 'Open', testData: null, expectedResult: 'Opens', sourceSharedStepGroupId: null, readOnly: false }] })),
            ...sideReads,
        });

        const detail = parse<{ steps: Array<Record<string, unknown>> }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail.steps).toEqual([{ step: 1, action: 'Open', expectedResult: 'Opens' }]);
        expect(calls.some((c) => c.path.includes('shared-steps'))).toBe(false);
    });

    it('[FR-6] AC-6.4: if the group names cannot be read the mark stays {id} with the reason; the refusal is not hidden', async () => {
        const { client } = fakeClient({ '/projects/p1/test-cases/tc-1': ok(testCase(1, { typedSteps: typed })), '/projects/p1/shared-steps': refused(403), ...sideReads });

        const detail = parse<{ steps: Array<{ sharedStep?: { id: string; name?: string; note?: string } }> }>(await getTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1' }));

        expect(detail.steps[0]?.sharedStep?.id).toBe(GA);
        expect(detail.steps[0]?.sharedStep?.name).toBeUndefined();
        expect(detail.steps[0]?.sharedStep?.note).toContain('group names unavailable: refused');
    });
});
