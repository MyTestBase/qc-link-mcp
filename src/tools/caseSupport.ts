import type { QcLinkClient } from '../client/QcLinkClient.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { describeFeature } from '../client/version.js';
import { toTestCaseDetail, unwrap, unwrapCollection } from '../mappers/entities.js';
import { SOURCE_PREFIX, labelsOf, sourceIdOf, sourceLabel } from '../mappers/caseLabels.js';
import { DEFAULT_SOURCE_REPO } from '../config.js';
import { invalidArguments, refusal, type ToolOutput } from './types.js';

/**
 * What the case tools share (feature 131): the source-ID label, labels as QC-Link stores them, and
 * folder paths. `create_test_case`, `update_test_case`, `sync_test_cases` and the case reads all use
 * these, so they cannot disagree about what "the same case" or "the same folder" means.
 */

/**
 * The repository the source IDs written by this server belong to (feature 134 FR-5). Set once at startup from
 * `QC_LINK_SOURCE_REPO`; the default is the repository the backend's backfill used.
 */
let sourceRepoInUse = DEFAULT_SOURCE_REPO;
export const configureSourceRepo = (repo: string): void => {
    sourceRepoInUse = repo.trim() === '' ? DEFAULT_SOURCE_REPO : repo.trim();
};
export const sourceRepo = (): string => sourceRepoInUse;

export { SOURCE_PREFIX, sourceLabel, labelsOf, sourceIdOf, plainLabels } from '../mappers/caseLabels.js';

/** Folder id → the names from the top of the tree down to it. */
export interface FolderIndex {
    pathOf(folderId: string | undefined): string[] | undefined;
}

interface FolderRow {
    readonly name: string;
    readonly parentId: string | undefined;
}

export const buildFolderIndex = (rawFolders: readonly unknown[]): FolderIndex => {
    const rows = new Map<string, FolderRow>();
    for (const entry of rawFolders) {
        const r = (entry ?? {}) as Record<string, unknown>;
        if (typeof r.id !== 'string' || typeof r.name !== 'string') continue;
        rows.set(r.id, {
            name: r.name,
            parentId: typeof r.parentFolderId === 'string' ? r.parentFolderId : typeof r.parentId === 'string' ? r.parentId : undefined,
        });
    }
    return {
        pathOf(folderId): string[] | undefined {
            if (folderId === undefined) return undefined;
            const path: string[] = [];
            const seen = new Set<string>();
            let current: string | undefined = folderId;
            while (current !== undefined) {
                const row = rows.get(current);
                // A folder the tree does not hold (or a loop) gives no path rather than a wrong one.
                if (row === undefined || seen.has(current)) return undefined;
                seen.add(current);
                path.unshift(row.name);
                current = row.parentId;
            }
            return path;
        },
    };
};

/** The project's folder tree as an index — one request; the tree comes whole. */
export const loadFolderIndex = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; index: FolderIndex } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(`/projects/${projectId}/test-folders`);
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    return { ok: true, index: buildFolderIndex(unwrapCollection(answer.data).items) };
};

/** The case carrying exactly this source label. QC-Link's label filter is a substring match, so the match is confirmed here. */
export const findBySource = async (
    client: QcLinkClient,
    projectId: string,
    sourceId: string
): Promise<{ ok: true; found: Record<string, unknown> | undefined } | { ok: false; output: ToolOutput }> => {
    const label = sourceLabel(sourceId);
    for (let page = 1; page <= 5; page++) {
        const answer = await client.get(`/projects/${projectId}/test-cases`, { labels: label, limit: 100, page });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        const { items, total } = unwrapCollection(answer.data);
        for (const item of items) {
            const record = (item ?? {}) as Record<string, unknown>;
            if (labelsOf(record).includes(label) && record.isDeleted !== true) return { ok: true, found: record };
        }
        if (items.length === 0 || page * 100 >= total) break;
    }
    return { ok: true, found: undefined };
};

interface FolderRowWithId {
    readonly id: string;
    readonly name: string;
    readonly parentId: string | undefined;
}

/** Walk (and create what is missing of) a folder path. Existing folders are never renamed, moved or removed. */
export const ensureFolderPath = async (
    client: QcLinkWriteClient,
    projectId: string,
    path: readonly string[]
): Promise<{ ok: true; folderId: string; created: string[] } | { ok: false; output: ToolOutput; created: string[] }> => {
    const listed = await client.get(`/projects/${projectId}/test-folders`);
    if (!listed.ok) return { ok: false, output: refusal(listed.failure), created: [] };
    const rows: FolderRowWithId[] = unwrapCollection(listed.data).items.flatMap((entry) => {
        const r = (entry ?? {}) as Record<string, unknown>;
        return typeof r.id === 'string' && typeof r.name === 'string'
            ? [{ id: r.id, name: r.name, parentId: typeof r.parentFolderId === 'string' ? r.parentFolderId : undefined }]
            : [];
    });

    const created: string[] = [];
    let parentId: string | undefined;
    for (const name of path) {
        const existing = rows.find((row) => row.parentId === parentId && row.name.toLowerCase() === name.toLowerCase());
        if (existing) {
            parentId = existing.id;
            continue;
        }
        const made = await client.post(`/projects/${projectId}/test-folders`, {
            name,
            ...(parentId !== undefined ? { parentFolderId: parentId } : {}),
        });
        if (!made.ok) {
            const note = created.length > 0 ? ` Folders already created before this failure: ${created.join(' › ')}.` : '';
            return { ok: false, output: refusal({ ...made.failure, message: `${made.failure.message}${note}` }), created };
        }
        const row = (unwrap<unknown>(made.data) ?? {}) as Record<string, unknown>;
        if (typeof row.id !== 'string') {
            return { ok: false, output: invalidArguments(`QC-Link did not return the new folder "${name}".`), created };
        }
        rows.push({ id: row.id, name, parentId });
        created.push(name);
        parentId = row.id;
    }
    return { ok: true, folderId: parentId as string, created };
};

export const normaliseSteps = (steps: ReadonlyArray<{ action?: string | undefined; expectedResult?: string | undefined; testData?: string | undefined }>): string =>
    JSON.stringify(
        steps.map((step) => [(step.action ?? '').trim(), (step.expectedResult ?? '').trim(), (step.testData ?? '').trim()])
    );

/** A step in a comparison: the three texts and, when it came from (or is to come from) a shared step group, the group id. */
export interface ComparableStep {
    readonly action?: string | undefined;
    readonly expectedResult?: string | undefined;
    readonly testData?: string | undefined;
    readonly sharedStepGroupId?: string | undefined;
    readonly sharedStep?: { readonly id?: string | undefined } | undefined;
}

const groupIdOfStep = (step: ComparableStep): string | undefined => step.sharedStepGroupId ?? step.sharedStep?.id;

/**
 * Like `normaliseSteps`, and reference-aware (feature 135 FR-5, AC-5.4/5.5): when either side holds a step
 * that comes from a shared step group, the group id is part of the comparison, so copies of a group's steps
 * and a reference to the group are different, and a repeated reference is the same. With no mark on either
 * side it is exactly `normaliseSteps`, so cases that use no group compare as they always did.
 */
export const stepsDiffer = (have: readonly ComparableStep[], wanted: readonly ComparableStep[]): boolean => {
    const marked = [...have, ...wanted].some((step) => groupIdOfStep(step) !== undefined);
    if (!marked) return normaliseSteps(have) !== normaliseSteps(wanted);
    const key = (steps: readonly ComparableStep[]): string =>
        JSON.stringify(steps.map((step) => [(step.action ?? '').trim(), (step.expectedResult ?? '').trim(), (step.testData ?? '').trim(), groupIdOfStep(step) ?? '']));
    return key(have) !== key(wanted);
};


export interface CaseSelector {
    readonly testCaseId?: string | undefined;
    readonly key?: string | undefined;
    readonly sourceId?: string | undefined;
}

/** The case a call names — by id, key or source ID, exactly one — read in full. */
export const locateCase = async (
    client: QcLinkClient,
    projectId: string,
    selector: CaseSelector
): Promise<{ ok: true; raw: Record<string, unknown> } | { ok: false; output: ToolOutput }> => {
    const named = [selector.testCaseId, selector.key, selector.sourceId].filter((v) => v !== undefined).length;
    if (named !== 1) return { ok: false, output: invalidArguments('Give exactly one of testCaseId, key or sourceId to say which case.') };

    let path: string;
    if (selector.key !== undefined) {
        if (!client.supports('testCaseByKey')) {
            return { ok: false, output: refusal({ kind: 'unsupported', message: `This QC-Link cannot read a test case by its key (${describeFeature('testCaseByKey')}). Use testCaseId or sourceId.` }) };
        }
        path = `/projects/${projectId}/test-cases/by-key/${encodeURIComponent(selector.key)}`;
    } else if (selector.sourceId !== undefined) {
        const located = await findBySource(client, projectId, selector.sourceId);
        if (!located.ok) return located;
        if (!located.found || typeof located.found.id !== 'string') {
            return { ok: false, output: refusal({ kind: 'not_found', message: `No case in this project carries source ID ${selector.sourceId}.` }) };
        }
        path = `/projects/${projectId}/test-cases/${located.found.id}`;
    } else {
        path = `/projects/${projectId}/test-cases/${selector.testCaseId as string}`;
    }
    const answer = await client.get(path);
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    const raw = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
    if (typeof raw.id !== 'string') return { ok: false, output: invalidArguments('QC-Link did not return the case.') };
    return { ok: true, raw };
};

/** The fields a call may name on a case, for comparison with what the case holds. */
export interface WantedCase {
    readonly title?: string | undefined;
    readonly description?: string | undefined;
    readonly preconditions?: string | undefined;
    readonly expectedResult?: string | undefined;
    readonly priority?: string | undefined;
    readonly status?: string | undefined;
    readonly automationStatus?: string | undefined;
    readonly automationStatusReason?: string | undefined;
    readonly steps?: readonly ComparableStep[] | undefined;
    readonly labels?: readonly string[] | undefined;
}

const SCALARS = ['title', 'description', 'preconditions', 'expectedResult', 'priority', 'status', 'automationStatus', 'automationStatusReason'] as const;

/**
 * What differs between the case as QC-Link holds it (`raw`) and what a call wants — only the fields the
 * call named, and only where the values differ (131). `update_test_case` and `sync_test_cases` both
 * decide "changed" here, so a sync and a single update can never disagree.
 */
export const diffCase = (raw: Record<string, unknown>, wanted: WantedCase): Record<string, unknown> => {
    const detail = toTestCaseDetail(raw) as Record<string, unknown>;
    const changes: Record<string, unknown> = {};
    for (const name of SCALARS) {
        const value = wanted[name];
        if (value === undefined) continue;
        const now = name === 'automationStatus' || name === 'automationStatusReason' || name === 'preconditions' ? raw[name] : detail[name] ?? raw[name];
        if ((now ?? '') !== value) changes[name] = value;
    }
    if (wanted.steps !== undefined) {
        const have = (detail.steps as ComparableStep[]) ?? [];
        if (stepsDiffer(have, wanted.steps)) changes.steps = wanted.steps;
    }
    if (wanted.labels !== undefined) {
        // The source label is how the case is found again; replacing the labels must not drop it.
        const kept = labelsOf(raw).filter((label) => label.startsWith(SOURCE_PREFIX));
        const next = [...new Set([...wanted.labels, ...kept])];
        const have = new Set(labelsOf(raw));
        if (next.length !== have.size || next.some((label) => !have.has(label))) changes.labels = next;
    }
    return changes;
};


// ---- the adoption pass (feature 134 FR-7) --------------------------------------------------------------
//
// Cases this server created before it knew about source IDs carry the `source:<id>` label and no source ID.
// A server-side sync matches by source ID, so it would not recognise them and would create duplicates.
// Before the first server-side sync of a project in a process they are given their source ID.

/** Pages of 100 the pass reads; a project with more labelled cases than this is refused with instructions. */
export const ADOPTION_PAGES_MAX = 20;
const ADOPTION_PAGE_SIZE = 100;

export interface AdoptionRow {
    readonly id: string;
    readonly key: string | undefined;
    readonly sourceId: string;
    readonly version: number | undefined;
}

const adoptionDone = new Set<string>();
const memoKey = (client: QcLinkClient, projectId: string): string => `${client.address}|${projectId}`;

/** Forget which projects were adopted; for tests, since the memo lives as long as the process. */
export const resetAdoptionMemo = (): void => adoptionDone.clear();

/** Whether this process has already adopted the project's label-only cases. */
export const isAdopted = (client: QcLinkClient, projectId: string): boolean => adoptionDone.has(memoKey(client, projectId));

/**
 * The cases that hold a `source:<id>` label but no source ID — a bounded read (20 pages of 100), no writes.
 * Reaching the bound with cases still unchecked is refused, never silently passed over (AC-7.4).
 *
 * Feature 138: on QC-Link 2.28 or newer the read asks for `hasSourceId=false`, so only the cases that need a source ID
 * come back and the bound limits the work to do, not the size of the project. Older servers keep the 134 read, which pages
 * every labelled case and skips the adopted ones here. A returned row that already has a source ID is skipped either way,
 * so a server that ignores the filter never causes a write.
 */
export const scanForAdoption = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; rows: AdoptionRow[] } | { ok: false; output: ToolOutput }> => {
    const rows: AdoptionRow[] = [];
    let seen = 0;
    const narrowed = client.supports('caseSourceIdMissingFilter');
    for (let page = 1; page <= ADOPTION_PAGES_MAX; page++) {
        const answer = await client.get(`/projects/${projectId}/test-cases`, {
            labels: SOURCE_PREFIX,
            ...(narrowed ? { hasSourceId: 'false' } : {}),
            page,
            limit: ADOPTION_PAGE_SIZE,
        });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        const { items, total } = unwrapCollection(answer.data);
        for (const item of items) {
            const r = (item ?? {}) as Record<string, unknown>;
            if (r.isDeleted === true || typeof r.id !== 'string') continue;
            if (typeof r.sourceId === 'string' && r.sourceId !== '') continue;
            const sourceId = sourceIdOf(labelsOf(r));
            if (sourceId === undefined || sourceId === '') continue;
            rows.push({
                id: r.id,
                key: typeof r.key === 'string' ? r.key : undefined,
                sourceId,
                version: typeof r.currentVersionNumber === 'number' ? r.currentVersionNumber : undefined,
            });
        }
        seen += items.length;
        if (items.length === 0 || seen >= total) return { ok: true, rows };
    }
    return {
        ok: false,
        output: invalidArguments(
            narrowed
                ? `This project holds more than ${ADOPTION_PAGES_MAX * ADOPTION_PAGE_SIZE} cases labelled "${SOURCE_PREFIX}…" that have no source ID, more than the one-time check before a server-side sync covers, so nothing was synced. Ask for a backend backfill of source IDs for this project, or narrow the work to a smaller project.`
                : `This project holds more than ${ADOPTION_PAGES_MAX * ADOPTION_PAGE_SIZE} cases labelled "${SOURCE_PREFIX}…", more than the one-time check before a server-side sync covers, so nothing was synced. Ask for a backend backfill of source IDs for this project, or narrow the work to a smaller project. QC-Link API contract 2.28 or newer lets this check read only the cases that need a source ID, which removes the limit for a project that is already adopted.`
        ),
    };
};

/**
 * Give each row its source repository and source ID (the label stays). A source ID another case already
 * holds is reported by key and left alone; any other refusal stops the pass, since it would meet every case.
 * Marks the project adopted for the life of the process when the pass completes.
 */
export const adoptRows = async (
    client: QcLinkWriteClient,
    projectId: string,
    rows: readonly AdoptionRow[],
    repo: string
): Promise<{ ok: true; adopted: number; conflicts: string[] } | { ok: false; output: ToolOutput }> => {
    let adopted = 0;
    const conflicts: string[] = [];
    for (const row of rows) {
        const put = await client.put(`/projects/${projectId}/test-cases/${row.id}`, {
            sourceRepo: repo,
            sourceId: row.sourceId,
            ...(row.version !== undefined ? { expectedVersionNumber: row.version } : {}),
        });
        if (put.ok) {
            adopted++;
        } else if (put.failure.code === 'SOURCE_ID_EXISTS') {
            conflicts.push(row.key ?? row.id);
        } else {
            const done = adopted > 0 ? ` ${adopted} case(s) were given their source ID before this.` : '';
            return { ok: false, output: refusal({ ...put.failure, message: `${put.failure.message}${done} The sync was not run.` }) };
        }
    }
    adoptionDone.add(memoKey(client, projectId));
    return { ok: true, adopted, conflicts };
};

/** Mark a project as having nothing to adopt (the scan found none). */
export const markAdopted = (client: QcLinkClient, projectId: string): void => {
    adoptionDone.add(memoKey(client, projectId));
};
