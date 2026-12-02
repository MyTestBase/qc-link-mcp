/**
 * QC-Link's response shapes → the shapes a model reads well (feature 106).
 *
 * Pure functions, no HTTP, no MCP. Two jobs:
 *
 * 1. **Drop what a model cannot use.** QC-Link returns full nested owner and company objects on many
 *    entities; a model needs a name, not a row. Every field kept here costs context on every call.
 * 2. **Keep entries summary-shaped** (AC-10.3). The full entity is what `get_*` returns; listing
 *    tools return enough to choose one.
 *
 * QC-Link's payloads vary in shape between endpoints — some wrap in `data`, some do not — so every
 * reader here is defensive and never assumes a field exists.
 */

import { labelsOf, plainLabels, sourceIdOf } from './caseLabels.js';

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

/** QC-Link sometimes wraps a payload in `{ data: … }` and sometimes returns it bare. */
export const unwrap = <T>(body: unknown): T => {
    if (body && typeof body === 'object' && 'data' in body) {
        return (body as { data: T }).data;
    }
    return body as T;
};

/**
 * The collection total QC-Link reported **beside** a `data` array, if it reported one.
 *
 * QC-Link's paged lists put the rows in `data` and the total next to it — `{ data, total }` for test
 * cases and cycles, `{ data, meta: { total } }` for requirements and issues. Unwrapping `data` first
 * and counting the array would report the page length as the total, so a 140-case project reads as
 * "Showing all 25" with no next page (FR-10).
 */
const outerTotal = (body: unknown): number | undefined => {
    if (!body || typeof body !== 'object') return undefined;
    const record = body as Record<string, unknown>;
    return (
        num(record.total) ??
        num((record.meta as Record<string, unknown> | undefined)?.total) ??
        num((record.pagination as Record<string, unknown> | undefined)?.total)
    );
};

/** Pull a collection and its total out of whatever shape the endpoint used. */
export const unwrapCollection = (body: unknown): { items: unknown[]; total: number } => {
    const inner = unwrap<unknown>(body);
    if (Array.isArray(inner)) {
        // Never below what came back: a total smaller than the rows in hand is not a total.
        return { items: inner, total: Math.max(outerTotal(body) ?? inner.length, inner.length) };
    }

    if (inner && typeof inner === 'object') {
        const record = inner as Record<string, unknown>;
        for (const key of ['items', 'testCases', 'requirements', 'issues', 'projects', 'results', 'rows']) {
            if (Array.isArray(record[key])) {
                const items = record[key] as unknown[];
                const total =
                    num(record.total) ?? num((record.pagination as Record<string, unknown>)?.total) ?? items.length;
                return { items, total };
            }
        }
    }
    return { items: [], total: 0 };
};

const person = (value: unknown): string | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    const first = str(record.firstName);
    const last = str(record.lastName);
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || str(record.email) || undefined;
};

export interface ProjectSummary { id?: string | undefined; key?: string | undefined; name?: string | undefined; status?: string | undefined }
export const toProjectSummary = (raw: unknown): ProjectSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { id: str(r.id), key: str(r.key), name: str(r.name), status: str(r.status) };
};

export interface RequirementSummary { id?: string | undefined; key?: string | undefined; title?: string | undefined; status?: string | undefined; priority?: string | undefined }
export const toRequirementSummary = (raw: unknown): RequirementSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { id: str(r.id), key: str(r.key), title: str(r.title), status: str(r.status), priority: str(r.priority) };
};

export const toRequirementDetail = (raw: unknown): Record<string, unknown> => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const cases = Array.isArray(r.testCases) ? r.testCases.map(toTestCaseSummary) : undefined;
    return {
        ...toRequirementSummary(raw),
        description: str(r.description),
        acceptanceCriteria: str(r.acceptanceCriteria),
        // QC-Link calls a requirement's owner `assignedTo`.
        owner: person(r.owner) ?? person(r.assignedTo),
        coveredBy: cases,
        coverage: cases ? `${cases.length} linked test case(s)` : 'coverage not reported by this endpoint',
    };
};

export interface TestCaseSummary { id?: string | undefined; key?: string | undefined; title?: string | undefined; priority?: string | undefined; status?: string | undefined; owner?: string | undefined; folder?: string | undefined }
export const toTestCaseSummary = (raw: unknown): TestCaseSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const folder = r.folder as Record<string, unknown> | undefined;
    return {
        id: str(r.id),
        key: str(r.key),
        title: str(r.title) ?? str(r.name),
        priority: str(r.priority),
        status: str(r.status),
        owner: person(r.owner),
        folder: folder ? str(folder.name) : undefined,
    };
};

export interface TestCaseRow extends TestCaseSummary {
    folderId?: string | undefined;
    /** The ID in the source repository, read from the `source:` label (131 TD-2). */
    sourceId?: string | undefined;
    /** The repository the source ID belongs to, from the case itself (contract 2.24); absent on an older QC-Link. */
    sourceRepo?: string | undefined;
    /** Every label except the source label. */
    labels: string[];
}
/** A case as `list_test_cases` and `get_test_case` show it: the summary plus what the author wrote to find it by (131). */
export const toTestCaseRow = (raw: unknown): TestCaseRow => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const folder = r.folder as Record<string, unknown> | undefined;
    const labels = labelsOf(r);
    return {
        ...toTestCaseSummary(raw),
        folderId: str(r.folderId) ?? str(folder?.id),
        // The case's own source ID (contract 2.24) wins over the label it is also written as (134 AC-4.4).
        sourceId: str(r.sourceId) ?? sourceIdOf(labels),
        ...(str(r.sourceRepo) !== undefined ? { sourceRepo: str(r.sourceRepo) } : {}),
        labels: plainLabels(labels),
    };
};

/**
 * Steps are the reason `get_test_case` exists, and QC-Link has stored them in more than one shape
 * over time — a newline string in some rows, an array of objects in others, with disagreeing field
 * names between the API and the UI. Reading them defensively here is what stops a case looking empty
 * because it was authored through a different screen.
 */
const toSteps = (raw: unknown): Array<Record<string, unknown>> => {
    if (typeof raw === 'string') {
        return raw
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((action, index) => ({ step: index + 1, action }));
    }
    if (!Array.isArray(raw)) return [];
    return raw.map((entry, index) => {
        const e = (entry ?? {}) as Record<string, unknown>;
        return {
            step: num(e.ordinal) ?? num(e.order) ?? index + 1,
            action: str(e.action) ?? str(e.description) ?? str(e.step) ?? '',
            testData: str(e.testData),
            expectedResult: str(e.expectedResult) ?? str(e.expected),
            // Feature 135 FR-6: a step that came from a shared step group says which; inline steps carry no key at all.
            ...(typeof e.sourceSharedStepGroupId === 'string' && e.sourceSharedStepGroupId !== '' ? { sharedStep: { id: e.sourceSharedStepGroupId } } : {}),
        };
    });
};

export const toTestCaseDetail = (raw: unknown): Record<string, unknown> => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        ...toTestCaseRow(raw),
        // Present-but-empty is `null`, never left out: a missing field and an empty one read differently (131 AC-1.2).
        sourceId: str(r.sourceId) ?? sourceIdOf(labelsOf(r)) ?? null,
        description: str(r.description) ?? null,
        preconditions: str(r.preconditions) ?? null,
        expectedResult: str(r.expectedResult),
        automationStatus: str(r.automationStatus) ?? null,
        automationStatusReason: str(r.automationStatusReason) ?? null,
        versionNumber: num(r.currentVersionNumber) ?? null,
        // `typedSteps` (QC-Link feature 109) is the authoritative step list, shared steps expanded.
        // The legacy `steps` string is kept by QC-Link for old clients and is blank for structured
        // steps (backend bug #155) — reading it first would show every such case as having no steps.
        steps: Array.isArray(r.typedSteps) ? toSteps(r.typedSteps) : toSteps(r.steps),
        coversRequirements: Array.isArray(r.requirements) ? r.requirements.map(toRequirementSummary) : [],
        isAutomated: typeof r.isAutomated === 'boolean' ? r.isAutomated : undefined,
    };
};

export interface FolderSummary { id?: string | undefined; name?: string | undefined; parentId?: string | undefined }
export const toFolderSummary = (raw: unknown): FolderSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    // QC-Link names the parent `parentFolderId`; `parentId` is read too for older payloads.
    return { id: str(r.id), name: str(r.name), parentId: str(r.parentFolderId) ?? str(r.parentId) };
};

export interface CycleSummary {
    id?: string | undefined;
    name?: string | undefined;
    status?: string | undefined;
    iteration?: number | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    /** Since contract 2.36 / 2.38 (feature 144): the cycle's test plan and build, when it has them. */
    planId?: string | undefined;
    plan?: { id?: string | undefined; name?: string | undefined; state?: string | undefined } | undefined;
    buildId?: string | undefined;
    build?: { id?: string | undefined; name?: string | undefined; isOpen?: boolean | undefined } | undefined;
    /** Since contract 2.30: how many cases are blocked. */
    blockedCount?: number | undefined;
}

const nameRef = <T extends Record<string, unknown>>(value: unknown, keys: readonly string[]): T | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const r = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of keys) if (r[key] !== undefined && r[key] !== null) out[key] = r[key];
    return Object.keys(out).length > 0 ? (out as T) : undefined;
};
export const toCycleSummary = (raw: unknown): CycleSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        id: str(r.id),
        name: str(r.name),
        status: str(r.status),
        iteration: num(r.iteration),
        startDate: str(r.startDate),
        endDate: str(r.endDate),
        planId: str(r.planId),
        plan: nameRef(r.plan, ['id', 'name', 'state']),
        buildId: str(r.buildId),
        build: nameRef(r.build, ['id', 'name', 'isOpen']),
        blockedCount: num(r.blockedCount),
    };
};

/**
 * QC-Link's own totals for a cycle — `passedCount`, `failedCount`, `skippedCount`, `notExecutedCount` —
 * in which a case counts once by its effective status (contract 2.8, FR-6 AC-6.4). `undefined` unless
 * the cycle reports all four, so a partial row is never presented as the cycle's figures.
 */
export const cycleTotals = (
    raw: unknown
): { counts: Record<string, number>; disagreeingCases: number | undefined } | undefined => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const { passedCount: pass, failedCount: fail, skippedCount: skipped, notExecutedCount: notExecuted } = r;
    if (![pass, fail, skipped, notExecuted].every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
    return {
        counts: {
            pass: pass as number,
            fail: fail as number,
            skipped: skipped as number,
            // Since contract 2.30; absent on an older QC-Link, and then not reported as zero.
            ...(typeof r.blockedCount === 'number' ? { blocked: r.blockedCount } : {}),
            not_executed: notExecuted as number,
        },
        disagreeingCases: typeof r.disagreeingCount === 'number' ? r.disagreeingCount : undefined,
    };
};

export const toExecutionSummary = (raw: unknown): Record<string, unknown> => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        id: str(r.id),
        testCase: r.testCase ? toTestCaseSummary(r.testCase) : { id: str(r.testCaseId) },
        result: str(r.status) ?? str(r.result),
        // Since contract 2.8: what this case counts as in the cycle once its manual and automated
        // results are combined, and whether a pass and a fail both count. Absent on an older QC-Link.
        effectiveStatus: str(r.effectiveStatus),
        disagreeing: typeof r.disagreeing === 'boolean' ? r.disagreeing : undefined,
        // Where the result came from (manual, manual_assistant, automated_dispatch, automated_api), since 2.7.
        origin: str(r.origin),
        executedBy: person(r.executedBy),
        // QC-Link records when an execution finished as `endTime`.
        executedAt: str(r.executedAt) ?? str(r.endTime),
    };
};

export interface IssueSummary { id?: string | undefined; number?: number | undefined; title?: string | undefined; status?: string | undefined; statusCategory?: string | undefined; severity?: string | undefined; assignee?: string | undefined }
export const toIssueSummary = (raw: unknown): IssueSummary => {
    const r = (raw ?? {}) as Record<string, unknown>;
    // An issue's status is a project-defined status row (`{ name, category }`), not a string. The
    // category — `new`, `in_progress` or `closed` — is what tells open from closed, since status
    // names are whatever each project chose to call them.
    const status = r.status && typeof r.status === 'object' ? (r.status as Record<string, unknown>) : undefined;
    return {
        id: str(r.id),
        number: num(r.issueNumber),
        title: str(r.title),
        status: str(r.status) ?? str(status?.name),
        statusCategory: str(status?.category),
        severity: str(r.severity) ?? str(r.priority),
        assignee: person(r.assignee),
    };
};

export const toIssueDetail = (raw: unknown): Record<string, unknown> => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        ...toIssueSummary(raw),
        description: str(r.description),
        linkedTestCases: Array.isArray(r.testCases) ? r.testCases.map(toTestCaseSummary) : [],
        // QC-Link links issues to test cases, not to requirements. An empty list here would say
        // "this defect touches no requirement"; what is true is that QC-Link does not record it.
        ...(Array.isArray(r.requirements)
            ? { linkedRequirements: r.requirements.map(toRequirementSummary) }
            : {
                  requirements:
                      'QC-Link does not link issues to requirements directly. Read the linked test cases with get_test_case to see the requirements each covers.',
              }),
    };
};
