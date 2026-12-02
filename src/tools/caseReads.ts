import type { QcLinkClient } from '../client/QcLinkClient.js';
import { toIssueSummary, unwrapCollection } from '../mappers/entities.js';
import { labelsOf } from '../mappers/caseLabels.js';
import { refusal, type ToolOutput } from './types.js';

/**
 * The extra reads behind a full case (feature 131 FR-1): the project's custom-field definitions, so
 * values can be shown by name, and the issues that list the case, which QC-Link's case read omits.
 */

export interface FieldDefinition {
    readonly key: string;
    readonly name: string;
    readonly type: string;
    readonly options: readonly string[];
    readonly isRequired: boolean;
    readonly isActive: boolean;
    readonly defaultValue: string | undefined;
    readonly description: string | undefined;
}

const FIELD_PAGE_LIMIT = 100;

/** Active and inactive definitions of the project's test-case fields, keyed by `fieldKey`. */
export const loadFieldDefinitions = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; byKey: Map<string, FieldDefinition> } | { ok: false; output: ToolOutput }> => {
    // The docs say `activeOnly` defaults to false, the service to true; ask for all so a value under a
    // retired field is still named.
    const answer = await client.get(`/projects/${projectId}/custom-fields`, { entityType: 'test_case', activeOnly: 'false' });
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    const byKey = new Map<string, FieldDefinition>();
    for (const entry of unwrapCollection(answer.data).items.slice(0, FIELD_PAGE_LIMIT)) {
        const r = (entry ?? {}) as Record<string, unknown>;
        if (typeof r.fieldKey === 'string' && typeof r.fieldName === 'string') {
            byKey.set(r.fieldKey, {
                key: r.fieldKey,
                name: r.fieldName,
                type: typeof r.fieldType === 'string' ? r.fieldType : 'text',
                options: Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === 'string') : [],
                isRequired: r.isRequired === true,
                isActive: r.isActive !== false,
                defaultValue: typeof r.defaultValue === 'string' ? r.defaultValue : undefined,
                description: typeof r.description === 'string' ? r.description : undefined,
            });
        }
    }
    return { ok: true, byKey };
};

export interface NamedCustomValues {
    /** Values by field name. */
    readonly customProperties: Record<string, unknown>;
    /** Values whose field the project does not define; kept under their stored key (AC-1.3). */
    readonly unknownCustomProperties?: Record<string, unknown>;
}

export const nameCustomValues = (stored: unknown, byKey: ReadonlyMap<string, FieldDefinition>): NamedCustomValues => {
    const known: Record<string, unknown> = {};
    const unknown: Record<string, unknown> = {};
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
            const def = byKey.get(key);
            if (def) known[def.name] = value;
            else unknown[key] = value;
        }
    }
    return Object.keys(unknown).length > 0 ? { customProperties: known, unknownCustomProperties: unknown } : { customProperties: known };
};

const ISSUE_PAGE_SIZE = 100;
const ISSUE_PAGES_MAX = 5;
/** A case linked to more than this many issues is not a case this server will page through. */
const NARROWED_PAGES_MAX = 50;

export interface CaseIssues {
    readonly issues: ReturnType<typeof toIssueSummary>[];
    readonly scanned: number;
    /** True when the project has more issues than were checked, so the list may be incomplete (AC-1.4). */
    readonly truncated: boolean;
}

/**
 * The issues that list a case. QC-Link's case read does not return them and its issue list cannot be
 * filtered by case, so the project's issues are scanned (each row names its linked cases) — bounded,
 * and the answer says when it stopped early.
 */
export const findIssuesOfCase = async (
    client: QcLinkClient,
    projectId: string,
    testCaseId: string
): Promise<{ ok: true; found: CaseIssues } | { ok: false; output: ToolOutput }> => {
    const issues: ReturnType<typeof toIssueSummary>[] = [];
    let scanned = 0;
    let truncated = false;
    if (client.supports('caseIssues')) {
        // Contract 2.23: the issue list is narrowed to the case by QC-Link and read until complete (FR-3).
        for (let page = 1; page <= NARROWED_PAGES_MAX; page++) {
            const answer = await client.get('/issues', { projectId, testCaseId, page, limit: ISSUE_PAGE_SIZE });
            if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
            const { items, total } = unwrapCollection(answer.data);
            issues.push(...items.map(toIssueSummary));
            scanned += items.length;
            if (items.length === 0 || scanned >= total) break;
        }
        return { ok: true, found: { issues, scanned, truncated: false } };
    }
    for (let page = 1; page <= ISSUE_PAGES_MAX; page++) {
        const answer = await client.get('/issues', { projectId, page, limit: ISSUE_PAGE_SIZE });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        const { items, total } = unwrapCollection(answer.data);
        for (const item of items) {
            const r = (item ?? {}) as Record<string, unknown>;
            const linked = Array.isArray(r.testCases) ? r.testCases : [];
            if (linked.some((c) => ((c ?? {}) as Record<string, unknown>).id === testCaseId)) issues.push(toIssueSummary(item));
        }
        scanned += items.length;
        if (items.length === 0 || scanned >= total) break;
        if (page === ISSUE_PAGES_MAX) truncated = true;
    }
    return { ok: true, found: { issues, scanned, truncated } };
};

/** The cases carrying exactly this source label, drawn from a (possibly substring-matched) page. */
export const confirmedBySource = (rows: readonly unknown[], label: string): Record<string, unknown>[] =>
    rows
        .map((row) => (row ?? {}) as Record<string, unknown>)
        .filter((row) => row.isDeleted !== true && labelsOf(row).includes(label));
