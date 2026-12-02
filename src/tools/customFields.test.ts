import { describe, it, expect } from 'vitest';
import { defineCustomField, fieldKeyOf, listCustomFields, resolveCustomProperties } from './customFields.js';
import { createTestCase, updateTestCase } from './testCaseWrites.js';
import { loadFieldDefinitions } from './caseReads.js';
import { fakeClient, ok, refused, parse, refusalOf } from '../../tests/support/fakeClient.js';
import { fakeWriteClient } from '../../tests/support/fakeWriteClient.js';

/**
 * Feature 131 FR-5 — custom fields on test cases, against `qc-link-backend`'s shapes: a definition is
 * `{ id, fieldName, fieldKey, fieldType, options, isRequired, isActive, defaultValue, description }`
 * (options stored comma-separated, returned as an array); a case holds `customProperties` keyed by
 * `fieldKey`; an update replaces the whole object and unknown keys are stored silently.
 */
const FIELDS = '/projects/p1/custom-fields';
const CASES = '/projects/p1/test-cases';
const FOLDERS = '/projects/p1/test-folders';
const def = (over: Record<string, unknown>): Record<string, unknown> => ({
    id: 'cf', entityType: 'test_case', isActive: true, isRequired: false, options: [], ...over,
});
const persona = def({ fieldName: 'Persona', fieldKey: 'persona', fieldType: 'select', options: ['Landlord', 'Tenant'] });
const effort = def({ fieldName: 'Effort Points', fieldKey: 'effort_points', fieldType: 'number' });
const retired = def({ fieldName: 'Old', fieldKey: 'old', fieldType: 'text', isActive: false });
const required = def({ fieldName: 'Module', fieldKey: 'module', fieldType: 'text', isRequired: true });
const caseRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'tc-1', key: 'K-1', title: 'T', status: 'ready', labels: [], currentVersionNumber: 2, customProperties: { persona: 'Landlord' }, ...over,
});

describe('FR-5 (131): list_custom_fields', () => {
    it('[FR-5] AC-5.1: lists each active field with its name, key, type, options, required and default; retired ones are left out', async () => {
        const { client, calls } = fakeClient({ [FIELDS]: ok([persona, effort, retired, def({ fieldName: 'Gap', fieldKey: 'gap', fieldType: 'text', isRequired: true, defaultValue: 'none' })]) });

        const out = parse<{ total: number; fields: Array<Record<string, unknown>> }>(await listCustomFields.run(client, { projectId: 'p1' }));

        expect(out.total).toBe(3);
        expect(out.fields[0]).toEqual({ name: 'Persona', key: 'persona', type: 'select', options: ['Landlord', 'Tenant'], required: false });
        expect(out.fields[2]).toMatchObject({ name: 'Gap', required: true, default: 'none' });
        expect(calls[0]?.query).toEqual({ entityType: 'test_case', activeOnly: 'false' });
    });

    it('[FR-5] a refused read is a refusal, not an empty field list', async () => {
        const { client } = fakeClient({ [FIELDS]: refused(403) });

        expect(refusalOf(await listCustomFields.run(client, { projectId: 'p1' })).text).toContain('refused');
    });
});

describe('FR-5 (131): define_custom_field', () => {
    it('[FR-5] AC-5.2: creates a field of the named type for test cases, with options for a select', async () => {
        const { client, writes } = fakeWriteClient(
            { [FIELDS]: ok([]) },
            { [`POST ${FIELDS}`]: ok({ data: { fieldName: 'Technique', fieldKey: 'technique', fieldType: 'select' } }) }
        );

        const out = parse<{ created: boolean; field: { key: string } }>(
            await defineCustomField.run(client, { projectId: 'p1', fieldName: 'Technique', fieldType: 'select', options: ['BVA', 'EP'], isRequired: false })
        );

        expect(out).toMatchObject({ created: true, field: { key: 'technique' } });
        expect(writes[0]?.body).toEqual({ fieldName: 'Technique', fieldType: 'select', entityType: 'test_case', options: ['BVA', 'EP'], isRequired: false });
    });

    it('[FR-5] AC-5.3: a field whose key exists is returned as it is, and nothing is sent — even if its name is spelled differently', async () => {
        const { client, writes } = fakeWriteClient({ [FIELDS]: ok([persona]) }, {});

        const out = parse<{ created: boolean; alreadyExists: boolean; field: { name: string } }>(
            await defineCustomField.run(client, { projectId: 'p1', fieldName: 'PERSONA', fieldType: 'text' })
        );

        expect(out).toMatchObject({ created: false, alreadyExists: true, field: { name: 'Persona' } });
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.2: select needs options, other types take none, and an option with a comma is refused — before any request', async () => {
        const { client, reads, writes } = fakeWriteClient({}, {});

        const none = refusalOf(await defineCustomField.run(client, { projectId: 'p1', fieldName: 'X', fieldType: 'select' }));
        const stray = refusalOf(await defineCustomField.run(client, { projectId: 'p1', fieldName: 'X', fieldType: 'text', options: ['a'] }));
        const comma = refusalOf(await defineCustomField.run(client, { projectId: 'p1', fieldName: 'X', fieldType: 'multiselect', options: ['Edge, corner'] }));
        const blank = refusalOf(await defineCustomField.run(client, { projectId: 'p1', fieldName: '!!!', fieldType: 'text' }));

        expect([none.reason, stray.reason, comma.reason, blank.reason]).toEqual(Array(4).fill('invalid_arguments'));
        expect(comma.text).toContain('Edge, corner');
        expect([reads, writes]).toEqual([[], []]);
    });

    it('[FR-5] AC-5.7: a caller below Project Admin gets QC-Link\'s refusal, shown', async () => {
        const { client } = fakeWriteClient({ [FIELDS]: ok([]) }, { [`POST ${FIELDS}`]: refused(403, 'Requires project admin') });

        const out = refusalOf(await defineCustomField.run(client, { projectId: 'p1', fieldName: 'New', fieldType: 'text' }));

        expect(out.text).toContain('refused');
    });

    it('[FR-5] the key is derived the way QC-Link derives it', () => {
        expect(fieldKeyOf('Effort Points')).toBe('effort_points');
        expect(fieldKeyOf('  QA / Module #2 ')).toBe('qa_module_2');
        expect(fieldKeyOf('x'.repeat(80))).toHaveLength(50);
    });
});

describe('FR-5 (131): custom values are checked against the project\'s fields', () => {
    const defs = async (): Promise<Awaited<ReturnType<typeof loadFieldDefinitions>>> =>
        loadFieldDefinitions(fakeClient({ [FIELDS]: ok([persona, effort, retired, required]) }).client, 'p1');

    it('[FR-5] AC-5.4: a value may be named by field name (any case) or by key, and is stored under the key', async () => {
        const d = await defs();
        if (!d.ok) throw new Error('defs');

        const out = resolveCustomProperties(d.byKey, { PERSONA: 'Tenant', effort_points: 3, Module: 'm' }, { creating: false });

        expect(out).toEqual({ ok: true, values: { persona: 'Tenant', effort_points: 3, module: 'm' } });
    });

    it('[FR-5] AC-5.5: a value that does not fit, a retired field and an unknown name are each named', async () => {
        const d = await defs();
        if (!d.ok) throw new Error('defs');

        const out = resolveCustomProperties(d.byKey, { Persona: 'Admin', 'Effort Points': '3', Old: 'x', Bogus: 1 }, { creating: false });

        expect(out.ok).toBe(false);
        const errors = out.ok ? [] : out.errors.join(' | ');
        expect(errors).toContain('"Persona" must be one of: Landlord, Tenant');
        expect(errors).toContain('"Effort Points" must be a number');
        expect(errors).toContain('"Old" is not a custom field');
        expect(errors).toContain('"Bogus" is not a custom field');
    });

    it('[FR-5] AC-5.5: on create a required field without a value (and no default) is named; on update it is not demanded', async () => {
        const d = await defs();
        if (!d.ok) throw new Error('defs');

        const create = resolveCustomProperties(d.byKey, { Persona: 'Tenant' }, { creating: true });
        const update = resolveCustomProperties(d.byKey, { Persona: 'Tenant' }, { creating: false });

        expect(create.ok ? '' : create.errors.join(' ')).toContain('"Module" is required');
        expect(update.ok).toBe(true);
    });

    it('[FR-5] multiselect, boolean and date values are checked by type; an empty value clears an optional field only', async () => {
        const d = await loadFieldDefinitions(
            fakeClient({ [FIELDS]: ok([def({ fieldName: 'Tags', fieldKey: 'tags', fieldType: 'multiselect', options: ['a', 'b'] }), def({ fieldName: 'Flag', fieldKey: 'flag', fieldType: 'boolean' }), def({ fieldName: 'Due', fieldKey: 'due', fieldType: 'date' }), required]) }).client,
            'p1'
        );
        if (!d.ok) throw new Error('defs');

        expect(resolveCustomProperties(d.byKey, { Tags: ['a', 'c'] }, { creating: false }).ok).toBe(false);
        expect(resolveCustomProperties(d.byKey, { Flag: 'yes' }, { creating: false }).ok).toBe(false);
        expect(resolveCustomProperties(d.byKey, { Due: 'not a date' }, { creating: false }).ok).toBe(false);
        expect(resolveCustomProperties(d.byKey, { Tags: ['a', 'b'], Flag: true, Due: '2026-11-04' }, { creating: false }).ok).toBe(true);
        expect(resolveCustomProperties(d.byKey, { Tags: '' }, { creating: false })).toEqual({ ok: true, values: { tags: null } });
        expect(resolveCustomProperties(d.byKey, { Module: '' }, { creating: false }).ok).toBe(false);
    });
});

describe('FR-5 (131): customProperties on create and update', () => {
    it('[FR-5] AC-5.4: create sends the values under their keys', async () => {
        const { client, writes } = fakeWriteClient({ [FIELDS]: ok([persona, effort]) }, { [`POST ${CASES}`]: ok(caseRow()) });

        await createTestCase.run(client, { projectId: 'p1', title: 'T', customProperties: { Persona: 'Landlord', 'Effort Points': 5 } });

        expect((writes[0]?.body as Record<string, unknown>).customProperties).toEqual({ persona: 'Landlord', effort_points: 5 });
    });

    it('[FR-5] AC-5.5: a bad value on create is refused before anything is created — no case and no folder', async () => {
        const { client, writes } = fakeWriteClient({ [FIELDS]: ok([persona]) }, {});

        const out = refusalOf(await createTestCase.run(client, { projectId: 'p1', title: 'T', folderPath: ['New', 'Path'], customProperties: { Persona: 'Admin' } }));

        expect(out.reason).toBe('invalid_arguments');
        expect(out.text).toContain('Nothing was created');
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.6: an update that names one field keeps the others — QC-Link would replace the lot — and sends the version read', async () => {
        const { client, writes } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(caseRow({ customProperties: { persona: 'Landlord', effort_points: 3, old: 'kept' } })), [FIELDS]: ok([persona, effort]) },
            { [`PUT ${CASES}/tc-1`]: ok(caseRow({ currentVersionNumber: 3 })) }
        );

        const out = parse<{ updated: boolean; changed: string[] }>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { 'Effort Points': 8 } }));

        expect(out.changed).toEqual(['customProperties']);
        expect(writes[0]?.body).toEqual({ customProperties: { persona: 'Landlord', effort_points: 8, old: 'kept' }, expectedVersionNumber: 2 });
    });

    it('[FR-5] AC-5.6: naming values the case already holds changes nothing and sends nothing', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(caseRow()), [FIELDS]: ok([persona]) }, {});

        const out = parse<{ updated: boolean }>(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Landlord' } }));

        expect(out.updated).toBe(false);
        expect(writes).toEqual([]);
    });

    it('[FR-5] AC-5.5: a bad value or unknown name on update is refused, naming it, with nothing sent', async () => {
        const { client, writes } = fakeWriteClient({ [`${CASES}/tc-1`]: ok(caseRow()), [FIELDS]: ok([persona]) }, {});

        const out = refusalOf(await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Technique: 'EP' } }));

        expect(out.text).toContain('"Technique" is not a custom field');
        expect(writes).toEqual([]);
    });

    it('[FR-5] the folder tree is not needed to set custom values', async () => {
        const { client, reads } = fakeWriteClient(
            { [`${CASES}/tc-1`]: ok(caseRow({ customProperties: null })), [FIELDS]: ok([persona]) },
            { [`PUT ${CASES}/tc-1`]: ok(caseRow()) }
        );

        await updateTestCase.run(client, { projectId: 'p1', testCaseId: 'tc-1', customProperties: { Persona: 'Tenant' } });

        expect(reads.map((r) => r.path)).not.toContain(FOLDERS);
    });
});
