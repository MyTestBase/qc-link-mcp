import { describe, it, expect, afterEach } from 'vitest';
import { listTestCases, getTestCase } from './testCases.js';
import { createTestCase, updateTestCase } from './testCaseWrites.js';
import { configureSourceRepo } from './caseSupport.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';
import { classifyFailure } from '../client/errors.js';

/**
 * Feature 134 — what backend 133 (API contract 2.24) gave: the source ID as a real field, found by
 * `sourceId` / `sourceIdPrefix` / `sourceRepo`, and the `customProperty[<name>]` filter. A case row from
 * QC-Link 2.24 carries `sourceRepo` and `sourceId` (both `null` when unset).
 */
const CASES = '/projects/p1/test-cases';
const tree = ok([{ id: 'f-1', name: 'Leases', parentFolderId: null }]);
const side = { '/projects/p1/test-folders': tree, '/projects/p1/custom-fields': ok([]), '/issues': ok({ data: [], meta: { total: 0 } }) };
const row = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: `tc-${n}`,
    key: `K-${n}`,
    title: `Case ${n}`,
    folderId: 'f-1',
    labels: [`source:TC-${n}`],
    sourceRepo: 'example-functional-cases',
    sourceId: `TC-${n}`,
    ...over,
});
const conflict = { ok: false as const, failure: classifyFailure(409, 'Source ID already used', { code: 'SOURCE_ID_EXISTS' }) };

afterEach(() => configureSourceRepo(''));

describe('[FR-4] AC-4.1..4.7: finding cases on contract 2.24', () => {
    it('[FR-4] AC-4.1 / AC-4.4: sourceId, prefix and repository go to QC-Link, rows come back as QC-Link sent them, with sourceRepo from the case', async () => {
        const { client, calls } = fakeClient({ ...side, [CASES]: ok({ data: [row(1)], total: 1 }) }, '2.24');

        const page = parse<{ items: Array<Record<string, unknown>>; total: number }>(
            await listTestCases.run(client, { projectId: 'p1', sourceIdPrefix: 'TC-', sourceRepo: 'example-functional-cases' })
        );

        const query = calls.find((c) => c.path === CASES)?.query;
        expect(query).toMatchObject({ sourceIdPrefix: 'TC-', sourceRepo: 'example-functional-cases', page: 1 });
        expect(query?.labels).toBeUndefined();
        expect(calls.filter((c) => c.path === CASES)).toHaveLength(1);
        expect(page.total).toBe(1);
        expect(page.items[0]).toMatchObject({ sourceId: 'TC-1', sourceRepo: 'example-functional-cases', folderPath: ['Leases'] });
    });

    it('[FR-4] AC-4.2: sourceRepo alone lists every case from that repository', async () => {
        const { client, calls } = fakeClient({ ...side, [CASES]: ok({ data: [row(1), row(2)], total: 2 }) }, '2.24');

        const page = parse<{ total: number }>(await listTestCases.run(client, { projectId: 'p1', sourceRepo: 'example-functional-cases' }));

        expect(calls.find((c) => c.path === CASES)?.query.sourceRepo).toBe('example-functional-cases');
        expect(page.total).toBe(2);
    });

    it('[FR-4] AC-4.5: customProperty is sent as customProperty[<name>]; more than 5 is refused before anything is sent', async () => {
        const { client, calls } = fakeClient({ ...side, [CASES]: ok({ data: [], total: 0 }) }, '2.24');

        await listTestCases.run(client, { projectId: 'p1', customProperty: { Persona: 'Property Owner', module: 'Leases' } });
        expect(calls.find((c) => c.path === CASES)?.query).toMatchObject({ 'customProperty[Persona]': 'Property Owner', 'customProperty[module]': 'Leases' });

        const six = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`F${i}`, 'v']));
        const fresh = fakeClient({}, '2.24');
        expect(refusalOf(await listTestCases.run(fresh.client, { projectId: 'p1', customProperty: six })).reason).toBe('invalid_arguments');
        expect(fresh.calls).toEqual([]);
    });

    it('[FR-4] AC-4.5: customProperty combines with the label scan (it only narrows the page there)', async () => {
        const { client, calls } = fakeClient({ ...side, [CASES]: ok({ data: [row(1)], total: 1 }) }, '2.24');

        await listTestCases.run(client, { projectId: 'p1', label: 'source:TC-1', customProperty: { Persona: 'Landlord' } });

        expect(calls.find((c) => c.path === CASES)?.query).toMatchObject({ labels: 'source:TC-1', 'customProperty[Persona]': 'Landlord' });
    });

    it('[FR-4] AC-4.6: below 2.24 sourceRepo and customProperty are refused by name with the contract needed; nothing is sent', async () => {
        const a = fakeClient({}, '2.23');
        const repo = refusalOf(await listTestCases.run(a.client, { projectId: 'p1', sourceRepo: 'r' }));
        expect(repo.reason).toBe('unsupported');
        expect(repo.text).toContain('sourceRepo');
        expect(repo.text).toContain('2.24');

        const custom = refusalOf(await listTestCases.run(a.client, { projectId: 'p1', customProperty: { Persona: 'x' } }));
        expect(custom.text).toContain('customProperty');
        expect(a.calls).toEqual([]);
    });

    it('[FR-4] AC-4.6 / AC-4.7: below 2.24 sourceId keeps its label-scan behaviour; label is exact on every version', async () => {
        const lookalike = row(9, { labels: ['source:TC-10'], sourceId: null, sourceRepo: null });
        const { client, calls } = fakeClient({ ...side, [CASES]: ok({ data: [lookalike], total: 1 }) }, '2.22');

        const page = parse<{ total: number }>(await listTestCases.run(client, { projectId: 'p1', sourceId: 'TC-1' }));

        expect(calls.find((c) => c.path === CASES)?.query.labels).toBe('source:TC-1');
        expect(calls.find((c) => c.path === CASES)?.query.sourceId).toBeUndefined();
        expect(page.total).toBe(0);
    });

    it('[FR-4] sourceRepo cannot be combined with label', async () => {
        const { client, calls } = fakeClient({}, '2.24');
        expect(refusalOf(await listTestCases.run(client, { projectId: 'p1', sourceRepo: 'r', label: 'x' })).reason).toBe('invalid_arguments');
        expect(calls).toEqual([]);
    });

    it('[FR-4] AC-4.3: get_test_case by sourceId resolves through QC-Link\'s filter; none is not found, several are ambiguous by key', async () => {
        const found = fakeClient({ ...side, [CASES]: ok({ data: [row(1)], total: 1 }), [`${CASES}/tc-1`]: ok(row(1)) }, '2.24');
        const detail = parse<{ sourceId: string; sourceRepo: string }>(await getTestCase.run(found.client, { projectId: 'p1', sourceId: 'TC-1', sourceRepo: 'example-functional-cases' }));
        expect(found.calls[0]).toEqual({ path: CASES, query: { sourceId: 'TC-1', sourceRepo: 'example-functional-cases', page: 1, limit: 100 } });
        expect(detail).toMatchObject({ sourceId: 'TC-1', sourceRepo: 'example-functional-cases' });

        const none = fakeClient({ [CASES]: ok({ data: [], total: 0 }) }, '2.24');
        expect(refusalOf(await getTestCase.run(none.client, { projectId: 'p1', sourceId: 'TC-1' })).reason).toBe('not_found');

        const two = fakeClient({ [CASES]: ok({ data: [row(1), row(2)], total: 2 }) }, '2.24');
        const text = refusalOf(await getTestCase.run(two.client, { projectId: 'p1', sourceId: 'TC-1' })).text;
        expect(text).toContain('K-1, K-2');
    });

    it('[FR-4] get_test_case: sourceRepo needs sourceId, and is refused by name below 2.24', async () => {
        const a = fakeClient({}, '2.24');
        expect(refusalOf(await getTestCase.run(a.client, { projectId: 'p1', key: 'K-1', sourceRepo: 'r' })).reason).toBe('invalid_arguments');
        const b = fakeClient({}, '2.23');
        expect(refusalOf(await getTestCase.run(b.client, { projectId: 'p1', sourceId: 'TC-1', sourceRepo: 'r' })).text).toContain('sourceRepo');
        expect(a.calls.concat(b.calls)).toEqual([]);
    });
});

describe('[FR-5] AC-5.1..5.5: a source ID written by this server is a real source ID', () => {
    const made = ok({ id: 'tc-1', key: 'K-1', title: 'T', status: 'ready' });

    it('[FR-5] AC-5.1 / AC-5.2: create sends sourceRepo and sourceId and still the label; the default repository is named in the answer', async () => {
        const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: made }, '2.24');

        const out = parse<{ created: boolean; sourceRepo: string }>(await createTestCase.run(fake.client, { projectId: 'p1', title: 'T', sourceId: 'TC-ACH-001' }));

        expect(fake.writes[0]?.body).toMatchObject({ sourceRepo: 'example-functional-cases', sourceId: 'TC-ACH-001', labels: ['source:TC-ACH-001'] });
        expect(out.sourceRepo).toBe('example-functional-cases');
    });

    it('[FR-5] AC-5.2: QC_LINK_SOURCE_REPO sets the repository, and blank falls back to the default', async () => {
        configureSourceRepo('my-repo');
        const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: made }, '2.24');
        await createTestCase.run(fake.client, { projectId: 'p1', title: 'T', sourceId: 'A-1' });
        expect(fake.writes[0]?.body).toMatchObject({ sourceRepo: 'my-repo' });

        configureSourceRepo('   ');
        const again = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: made }, '2.24');
        await createTestCase.run(again.client, { projectId: 'p1', title: 'T', sourceId: 'A-1' });
        expect(again.writes[0]?.body).toMatchObject({ sourceRepo: 'example-functional-cases' });
    });

    it('[FR-5] AC-5.3: a 409 SOURCE_ID_EXISTS is "already exists", names the source ID, and is not retried', async () => {
        const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: conflict }, '2.24');

        const out = parse<{ created: boolean; alreadyExists: boolean; sourceId: string; next: string }>(
            await createTestCase.run(fake.client, { projectId: 'p1', title: 'T', sourceId: 'TC-ACH-001' })
        );

        expect(out).toMatchObject({ created: false, alreadyExists: true, sourceId: 'TC-ACH-001' });
        expect(out.next).toContain('TC-ACH-001');
        expect(fake.writes).toHaveLength(1);
    });

    it('[FR-5] a 409 that is not SOURCE_ID_EXISTS is still shown as received', async () => {
        const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: refused(409) }, '2.24');
        expect(refusalOf(await createTestCase.run(fake.client, { projectId: 'p1', title: 'T', sourceId: 'A-1' })).reason).toBe('conflict');
    });

    it('[FR-5] AC-5.4: below 2.24 only the label is written, and the answer names no repository', async () => {
        const fake = fakeWriteClient({ [CASES]: ok({ data: [], total: 0 }) }, { [`POST ${CASES}`]: made }, '2.23');

        const out = parse<{ sourceRepo?: string }>(await createTestCase.run(fake.client, { projectId: 'p1', title: 'T', sourceId: 'TC-ACH-001' }));

        expect(fake.writes[0]?.body).not.toHaveProperty('sourceRepo');
        expect(fake.writes[0]?.body).not.toHaveProperty('sourceId');
        expect((fake.writes[0]?.body as { labels: string[] }).labels).toEqual(['source:TC-ACH-001']);
        expect(out.sourceRepo).toBeUndefined();
    });

    it('[FR-5] create without a sourceId sends no source fields on any version', async () => {
        const fake = fakeWriteClient({}, { [`POST ${CASES}`]: made }, '2.24');
        await createTestCase.run(fake.client, { projectId: 'p1', title: 'T' });
        expect(fake.writes[0]?.body).not.toHaveProperty('sourceRepo');
    });

    it('[FR-5] AC-5.1: update by sourceId gives a label-only case its pair, keeping the label', async () => {
        const labelOnly = row(1, { sourceRepo: null, sourceId: null, currentVersionNumber: 2 });
        const fake = fakeWriteClient(
            { [CASES]: ok({ data: [labelOnly], total: 1 }), [`${CASES}/tc-1`]: ok(labelOnly) },
            { [`PUT ${CASES}/tc-1`]: ok(labelOnly) },
            '2.24'
        );

        const out = parse<{ changed: string[]; sourceRepo: string }>(await updateTestCase.run(fake.client, { projectId: 'p1', sourceId: 'TC-1', title: 'Renamed' }));

        expect(fake.writes[0]?.body).toMatchObject({ title: 'Renamed', sourceRepo: 'example-functional-cases', sourceId: 'TC-1', expectedVersionNumber: 2 });
        expect(out.changed).toEqual(expect.arrayContaining(['title', 'sourceRepo', 'sourceId']));
        expect(out.sourceRepo).toBe('example-functional-cases');
    });

    it('[FR-5] AC-5.1: update by sourceId does not re-send a pair the case already holds, and below 2.24 sends none', async () => {
        const held = row(1, { currentVersionNumber: 2 });
        const a = fakeWriteClient({ [CASES]: ok({ data: [held], total: 1 }), [`${CASES}/tc-1`]: ok(held) }, { [`PUT ${CASES}/tc-1`]: ok(held) }, '2.24');
        await updateTestCase.run(a.client, { projectId: 'p1', sourceId: 'TC-1', title: 'Renamed' });
        expect(a.writes[0]?.body).not.toHaveProperty('sourceId');

        const older = row(1, { sourceRepo: undefined, sourceId: undefined, currentVersionNumber: 2 });
        const b = fakeWriteClient({ [CASES]: ok({ data: [older], total: 1 }), [`${CASES}/tc-1`]: ok(older) }, { [`PUT ${CASES}/tc-1`]: ok(older) }, '2.23');
        await updateTestCase.run(b.client, { projectId: 'p1', sourceId: 'TC-1', title: 'Renamed' });
        expect(b.writes[0]?.body).not.toHaveProperty('sourceRepo');
    });

    it('[FR-5] AC-5.5: replacing labels never drops the source label (unchanged on 2.24)', async () => {
        const held = row(1, { labels: ['source:TC-1', 'old'], currentVersionNumber: 2 });
        const fake = fakeWriteClient({ [`${CASES}/tc-1`]: ok(held) }, { [`PUT ${CASES}/tc-1`]: ok(held) }, '2.24');

        await updateTestCase.run(fake.client, { projectId: 'p1', testCaseId: 'tc-1', labels: ['new'] });

        expect((fake.writes[0]?.body as { labels: string[] }).labels).toEqual(['new', 'source:TC-1']);
    });
});
