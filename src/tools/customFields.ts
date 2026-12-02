import { z } from 'zod';
import { unwrap } from '../mappers/entities.js';
import { loadFieldDefinitions, type FieldDefinition } from './caseReads.js';
import { defineTool, defineWriteTool, invalidArguments, refusal } from './types.js';

/**
 * Custom fields on test cases (feature 131 FR-5). QC-Link supports them on test cases only, defined
 * per project; values sit on the case keyed by the field's key. Two QC-Link behaviours shape this file:
 * an update **replaces** every value, and an unknown key is **silently stored** — so values are
 * checked here against the definitions, and an update is merged here.
 */

export const FIELD_TYPES = ['text', 'number', 'select', 'multiselect', 'date', 'boolean'] as const;

/** The key QC-Link derives from a field's name: lowercase, anything else becomes `_`, at most 50 characters. */
export const fieldKeyOf = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50);

const view = (def: FieldDefinition): Record<string, unknown> => ({
    name: def.name,
    key: def.key,
    type: def.type,
    ...(def.options.length > 0 ? { options: def.options } : {}),
    required: def.isRequired,
    ...(def.defaultValue !== undefined ? { default: def.defaultValue } : {}),
    ...(def.description !== undefined ? { description: def.description } : {}),
});

export const listCustomFields = defineTool({
    name: 'list_custom_fields',
    description:
        'List the custom fields a project defines for test cases — name, key, type (text, number, select, multiselect, date, boolean), the options of a select, and whether a value is required. Use this before setting customProperties on a case, so values are named and typed as the project expects.',
    schema: z.object({ projectId: z.string().min(1) }),
    run: async (client, args) => {
        const defs = await loadFieldDefinitions(client, args.projectId);
        if (!defs.ok) return defs.output;
        const active = [...defs.byKey.values()].filter((d) => d.isActive);
        return JSON.stringify({ total: active.length, fields: active.map(view) }, null, 2);
    },
});

export const defineCustomField = defineWriteTool({
    name: 'define_custom_field',
    description:
        'CHANGES QC-LINK: add a custom field for test cases to a project (a Project Admin may). Give the name and type; select and multiselect need options. Asking again for a name whose field exists returns the existing field and changes nothing; an existing field is never edited. Nothing here deletes.',
    schema: z.object({
        projectId: z.string().min(1),
        fieldName: z.string().trim().min(1).max(100),
        fieldType: z.enum(FIELD_TYPES),
        options: z.array(z.string().trim().min(1).max(100)).max(100).optional().describe('The choices of a select or multiselect. A choice cannot contain a comma.'),
        isRequired: z.boolean().optional(),
        defaultValue: z.string().max(500).optional(),
        description: z.string().max(500).optional(),
    }),
    run: async (client, args) => {
        const key = fieldKeyOf(args.fieldName);
        if (key === '') return invalidArguments('The field name must contain letters or digits.');
        const choice = args.fieldType === 'select' || args.fieldType === 'multiselect';
        if (choice && (args.options === undefined || args.options.length === 0)) {
            return invalidArguments(`A ${args.fieldType} field needs options.`);
        }
        if (!choice && args.options !== undefined && args.options.length > 0) {
            return invalidArguments(`Options apply to select and multiselect fields, not ${args.fieldType}.`);
        }
        const comma = args.options?.find((o) => o.includes(','));
        if (comma !== undefined) {
            return invalidArguments(`The option "${comma}" contains a comma, which QC-Link cannot store inside an option. Rephrase it.`);
        }

        const defs = await loadFieldDefinitions(client, args.projectId);
        if (!defs.ok) return defs.output;
        const existing = defs.byKey.get(key);
        if (existing !== undefined) {
            return JSON.stringify(
                { created: false, alreadyExists: true, field: view(existing), note: 'A field with this key already exists, so nothing was created and it was not changed.' },
                null,
                2
            );
        }

        const made = await client.post(`/projects/${args.projectId}/custom-fields`, {
            fieldName: args.fieldName,
            fieldType: args.fieldType,
            entityType: 'test_case',
            ...(choice ? { options: args.options } : {}),
            ...(args.isRequired !== undefined ? { isRequired: args.isRequired } : {}),
            ...(args.defaultValue !== undefined ? { defaultValue: args.defaultValue } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
        });
        if (!made.ok) return refusal(made.failure);
        const row = (unwrap<unknown>(made.data) ?? {}) as Record<string, unknown>;
        return JSON.stringify(
            { created: true, field: { name: row.fieldName ?? args.fieldName, key: row.fieldKey ?? key, type: row.fieldType ?? args.fieldType } },
            null,
            2
        );
    },
});

/** What a call may say about custom values: field name or key → value. */
export const customPropertiesSchema = z
    .record(z.string().trim().min(1).max(100), z.unknown())
    .optional()
    .describe('Custom-field values by field name or key (see list_custom_fields). Values you do not name are left as they are.');

const checkValue = (def: FieldDefinition, value: unknown): string | undefined => {
    switch (def.type) {
        case 'text':
            return typeof value === 'string' ? undefined : 'must be text';
        case 'number':
            return typeof value === 'number' && Number.isFinite(value) ? undefined : 'must be a number (not text)';
        case 'boolean':
            return typeof value === 'boolean' ? undefined : 'must be true or false';
        case 'date':
            return typeof value === 'string' && !Number.isNaN(new Date(value).getTime()) ? undefined : 'must be a date such as 2026-11-04';
        case 'select':
            return typeof value === 'string' && def.options.includes(value) ? undefined : `must be one of: ${def.options.join(', ')}`;
        case 'multiselect':
            return Array.isArray(value) && value.every((v) => typeof v === 'string' && def.options.includes(v))
                ? undefined
                : `must be a list drawn from: ${def.options.join(', ')}`;
        default:
            return undefined;
    }
};

const isEmpty = (value: unknown): boolean => value === null || value === '' || value === undefined;

export type ResolvedValues = { ok: true; values: Record<string, unknown> } | { ok: false; errors: string[] };

/**
 * The named values, keyed by field key and checked against the project's **active** definitions.
 * A name the project does not define, a value that does not fit, and (on create) a required field left
 * empty without a default are each named; nothing is sent when any is wrong.
 */
export const resolveCustomProperties = (
    byKey: ReadonlyMap<string, FieldDefinition>,
    input: Record<string, unknown>,
    options: { creating: boolean }
): ResolvedValues => {
    const active = [...byKey.values()].filter((d) => d.isActive);
    const errors: string[] = [];
    const values: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(input)) {
        const def = active.find((d) => d.key === name) ?? active.find((d) => d.name.toLowerCase() === name.toLowerCase());
        if (def === undefined) {
            errors.push(`"${name}" is not a custom field of this project${active.length > 0 ? ` (defined: ${active.map((d) => d.name).join(', ')})` : ''}.`);
            continue;
        }
        if (isEmpty(value)) {
            if (def.isRequired) errors.push(`"${def.name}" is required and cannot be emptied.`);
            else values[def.key] = null;
            continue;
        }
        const problem = checkValue(def, value);
        if (problem !== undefined) errors.push(`"${def.name}" ${problem}.`);
        else values[def.key] = value;
    }
    if (options.creating) {
        for (const def of active) {
            if (def.isRequired && def.defaultValue === undefined && isEmpty(values[def.key])) {
                errors.push(`"${def.name}" is required and has no value.`);
            }
        }
    }
    return errors.length > 0 ? { ok: false, errors } : { ok: true, values };
};

/** The values the case holds now, then the named ones over them — QC-Link replaces the whole object on update. */
export const mergeCustomValues = (current: unknown, named: Record<string, unknown>): { merged: Record<string, unknown>; changed: boolean } => {
    const have = current && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, unknown>) : {};
    const merged = { ...have, ...named };
    return { merged, changed: JSON.stringify(sorted(have)) !== JSON.stringify(sorted(merged)) };
};

const sorted = (o: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/**
 * The named values that differ from what the case holds — the body of a `customPropertiesPatch`
 * (contract 2.23, feature 134 FR-2). A value equal to the stored one is left out, so naming what the case
 * already holds sends nothing; a `null` for a value the case does not hold is no change either.
 */
export const diffCustomValues = (current: unknown, named: Record<string, unknown>): Record<string, unknown> => {
    const have = current && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, unknown>) : {};
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(named)) {
        const now = have[key];
        const same = value === null ? now === undefined || now === null || now === '' : JSON.stringify(now) === JSON.stringify(value);
        if (!same) patch[key] = value;
    }
    return patch;
};
