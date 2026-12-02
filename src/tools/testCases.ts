import { z } from 'zod';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import { toFolderSummary, toIssueSummary, toTestCaseDetail, toTestCaseRow } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { renderLocalPage, getPaged, unsupported } from './helpers.js';
import { invalidArguments, refusal, type ToolOutput } from './types.js';
import { loadGroups, namesById } from './sharedStepSupport.js';
import { provenanceOf } from './provenance.js';
import { loadFolderIndex, sourceLabel, labelsOf, type FolderIndex } from './caseSupport.js';
import { confirmedBySource, findIssuesOfCase, loadFieldDefinitions, nameCustomValues } from './caseReads.js';
import { boundResponse, buildPage, normalisePageRequest } from '../mappers/paging.js';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { defineTool } from './types.js';

export const listTestFolders = defineTool({
    name: 'list_test_folders',
    description:
        'Show how a project\'s test cases are organised, as a folder tree. Use to orient yourself before listing cases, or when asked what areas a project covers.',
    schema: z.object({
        projectId: z.string().min(1),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    // QC-Link returns the whole tree at once, so the page is cut here. Each folder names its parent,
    // so a page can be placed in the tree without the rest.
    run: async (client, args) =>
        renderLocalPage(await client.get(`/projects/${args.projectId}/test-folders`), toFolderSummary, args.page, args.pageSize),
});

/** A page with each row on one line: a 100-row page of pretty-printed rows overruns the response bound. */
const renderRows = <P extends { readonly items: readonly unknown[] }>(page: P): string => {
    const { items, ...rest } = page;
    const rows = items.map((item) => `    ${JSON.stringify(item)}`).join(',\n');
    return boundResponse(`{\n  "items": [${rows.length > 0 ? `\n${rows}\n  ` : ''}],\n${JSON.stringify(rest, null, 2).slice(2)}`);
};

/** QC-Link takes at most this many custom-field filters on one request. */
const MAX_CUSTOM_FILTERS = 5;
const SCAN_PAGE_SIZE = 100;
const SCAN_PAGES_MAX = 10;

type Row = Record<string, unknown>;

/** A summary row with its folder's full path, so two folders called "Reports" are told apart (FR-2). */
const withPath = (raw: unknown, folders: FolderIndex, versioned = false): Record<string, unknown> => {
    // The leaf `folder` name is left out: `folderPath` ends with it, and a 100-row page must fit the response bound.
    const { folder, ...summary } = toTestCaseRow(raw);
    const r = (raw ?? {}) as Row;
    return {
        ...summary,
        folderPath: folders.pathOf(summary.folderId) ?? (folder !== undefined ? [folder] : undefined),
        // Contract 2.25 (135 FR-9): the version, the time of the last save and who made it; absent below 2.25 so an older answer is unchanged.
        ...(versioned
            ? {
                  versionNumber: typeof r.currentVersionNumber === 'number' ? r.currentVersionNumber : null,
                  updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : null,
                  updatedBy: typeof r.updatedById === 'string' ? r.updatedById : null,
              }
            : {}),
    };
};

const UPDATED_SINCE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** An ISO 8601 date-time with `Z` or an offset, or a date alone (UTC midnight) — QC-Link's own grammar; a real calendar instant only. */
export const isUpdatedSince = (value: string): boolean => {
    const m = UPDATED_SINCE.exec(value);
    if (!m) return false;
    const [y, mo, d, h = 0, mi = 0, sec = 0] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((n) => Number(n ?? 0));
    if ((mo as number) < 1 || (mo as number) > 12 || (h as number) > 23 || (mi as number) > 59 || (sec as number) > 59) return false;
    const day = new Date(Date.UTC(y as number, (mo as number) - 1, d as number));
    if (day.getUTCFullYear() !== y || day.getUTCMonth() !== (mo as number) - 1 || day.getUTCDate() !== d) return false;
    const zone = m[7];
    if (zone !== undefined && zone !== 'Z') {
        const [zh, zm] = zone.slice(1).split(':').map(Number);
        if ((zh as number) > 23 || (zm as number) > 59) return false;
    }
    return true;
};

export const listTestCases = defineTool({
    name: 'list_test_cases',
    description:
        'List a project\'s test cases, optionally narrowed to a folder, a status, a priority, a source ID or label, or a search term. Each row carries the case\'s sourceId, labels and full folderPath. `search` matches TITLES ONLY — to find cases synced from a repository use sourceId (exact, e.g. TC-POA-LED-001), sourceIdPrefix (e.g. TC-POA-LED) or label (exact); give at most one of those three. sourceRepo narrows by the repository a case came from, and customProperty by the value of a custom field. Listing a folder includes cases in its sub-folders. Use get_test_case for one case\'s steps. On QC-Link API contract 2.25 or newer each row also carries versionNumber, updatedAt (when the row was last saved, for any reason) and updatedBy (the id of who saved it), and updatedSince (an ISO 8601 time with Z or an offset, or a date; inclusive) lists only cases saved at or after it — use it to read what changed instead of every case.',
    schema: z.object({
        projectId: z.string().min(1),
        folderId: z.string().optional().describe('Restrict to this folder and everything beneath it.'),
        status: z.string().optional(),
        priority: z.string().optional(),
        search: z.string().optional().describe('Matches case titles only.'),
        sourceId: z.string().trim().min(1).max(80).optional().describe('Only the case with exactly this source ID.'),
        sourceIdPrefix: z.string().trim().min(1).max(80).optional().describe('Only cases whose source ID starts with this, such as TC-POA-LED.'),
        label: z.string().trim().min(1).max(100).optional().describe('Only cases holding exactly this label.'),
        sourceRepo: z.string().trim().min(1).max(200).optional().describe('Only cases from this source repository (QC-Link contract 2.24 or newer); alone it lists every case from that repository, and it narrows sourceId or sourceIdPrefix.'),
        customProperty: z
            .record(z.string().trim().min(1).max(100), z.string().trim().min(1).max(200))
            .optional()
            .describe('Only cases whose custom fields hold these values: field name or key to value, at most 5 (QC-Link contract 2.24 or newer). A multiselect field matches when it contains the value.'),
        hideDeprecated: z.boolean().optional().describe('Leave out cases whose status is deprecated.'),
        updatedSince: z
            .string()
            .trim()
            .refine(isUpdatedSince, 'updatedSince must be an ISO 8601 date-time with Z or an offset (2026-11-05T10:00:00Z), or a date (2026-11-05)')
            .optional()
            .describe('Only cases last saved at or after this time (QC-Link contract 2.25 or newer). ISO 8601 with Z or an offset, or a date read as UTC midnight; not in the future. Combines with every other filter.'),
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(100).optional(),
    }),
    run: async (client, args) => {
        // An older QC-Link accepts `hideDeprecated` and ignores it, returning the deprecated cases the
        // model was told are gone. On one of those, say so instead of sending it (FR-5 AC-5.6).
        if (args.hideDeprecated === true && !client.supports('testCaseHideDeprecated')) {
            return unsupported(
                `This QC-Link cannot leave out deprecated test cases (${describeFeature('testCaseHideDeprecated')}). List the cases and read each one's status instead.`
            );
        }
        if (args.updatedSince !== undefined && !client.supports('caseListVersion')) {
            return unsupported(`This QC-Link cannot narrow cases by when they were last saved (updatedSince; ${describeFeature('caseListVersion')}). List the cases and read each one's version instead. Nothing was sent.`);
        }
        const versioned = client.supports('caseListVersion');
        const matchers = [args.sourceId, args.sourceIdPrefix, args.label].filter((v) => v !== undefined).length;
        if (matchers > 1) return refusal({ kind: 'invalid_arguments', message: 'Give at most one of sourceId, sourceIdPrefix and label.' });

        // New inputs an older QC-Link would silently ignore are refused by name (134 AC-4.6, D-6).
        const filtersByServer = client.supports('caseSourceId');
        if (args.sourceRepo !== undefined && !filtersByServer) {
            return unsupported(`This QC-Link cannot narrow cases by source repository (sourceRepo; ${describeFeature('caseSourceId')}). Use sourceId, sourceIdPrefix or label.`);
        }
        const customFilters = Object.entries(args.customProperty ?? {});
        if (customFilters.length > 0 && !client.supports('caseCustomPropertyFilter')) {
            return unsupported(`This QC-Link cannot filter cases by custom-field value (customProperty; ${describeFeature('caseCustomPropertyFilter')}). List the cases and read each one's custom values instead.`);
        }
        if (customFilters.length > MAX_CUSTOM_FILTERS) {
            return invalidArguments(`customProperty names ${customFilters.length} fields; at most ${MAX_CUSTOM_FILTERS} can be filtered at once.`);
        }
        if (args.sourceRepo !== undefined && args.label !== undefined) {
            return invalidArguments('sourceRepo cannot be combined with label; use sourceId or sourceIdPrefix with it.');
        }

        const shared = {
            folderId: args.folderId,
            status: args.status,
            priority: args.priority,
            search: args.search,
            hideDeprecated: args.hideDeprecated === true ? 'true' : undefined,
            updatedSince: args.updatedSince,
            ...Object.fromEntries(customFilters.map(([name, value]) => [`customProperty[${name}]`, value])),
        };

        // Contract 2.24: QC-Link filters by source ID, prefix and repository itself — no page scan here (134 FR-4).
        if (filtersByServer && args.label === undefined && (args.sourceId !== undefined || args.sourceIdPrefix !== undefined || args.sourceRepo !== undefined)) {
            const answer = await getPaged(client, `/projects/${args.projectId}/test-cases`, args.page, args.pageSize, {
                ...shared,
                sourceId: args.sourceId,
                sourceIdPrefix: args.sourceIdPrefix,
                sourceRepo: args.sourceRepo,
            });
            if (!answer.ok) return refusal(answer.failure);
            const request = normalisePageRequest(args.page, args.pageSize);
            const { items, total } = unwrapCollection(answer.data);
            const folders = await loadFolderIndex(client, args.projectId);
            if (!folders.ok) return folders.output;
            return renderRows(buildPage(items.map((row) => withPath(row, folders.index, versioned)), total, request));
        }

        if (matchers === 0) {
            const answer = await getPaged(client, `/projects/${args.projectId}/test-cases`, args.page, args.pageSize, shared);
            if (!answer.ok) return refusal(answer.failure);
            const request = normalisePageRequest(args.page, args.pageSize);
            const { items, total } = unwrapCollection(answer.data);
            const folders = await loadFolderIndex(client, args.projectId);
            if (!folders.ok) return folders.output;
            return renderRows(buildPage(items.map((row) => withPath(row, folders.index, versioned)), total, request));
        }

        // QC-Link's `labels` filter is a substring match, so it only narrows; the exact test is made here
        // (131 TD-3), over a bounded number of pages, and the answer says if it stopped early (AC-2.4).
        const wanted = args.sourceId !== undefined ? sourceLabel(args.sourceId) : args.sourceIdPrefix !== undefined ? sourceLabel(args.sourceIdPrefix) : (args.label as string);
        const exact = args.sourceIdPrefix === undefined;
        const request = normalisePageRequest(args.page, args.pageSize);
        const need = request.page * request.pageSize + 1;
        const confirmed: Row[] = [];
        let scanned = 0;
        let complete = false;
        for (let page = 1; page <= SCAN_PAGES_MAX; page++) {
            const answer = await client.get(`/projects/${args.projectId}/test-cases`, { ...shared, labels: wanted, page, limit: SCAN_PAGE_SIZE });
            if (!answer.ok) return refusal(answer.failure);
            const { items, total } = unwrapCollection(answer.data);
            scanned += items.length;
            if (exact) confirmed.push(...confirmedBySource(items, wanted));
            else
                confirmed.push(
                    ...items
                        .map((row) => (row ?? {}) as Row)
                        .filter((row) => row.isDeleted !== true && labelsOf(row).some((l) => l.startsWith(wanted)))
                );
            if (items.length === 0 || scanned >= total) {
                complete = true;
                break;
            }
            if (confirmed.length >= need) break;
        }
        const folders = await loadFolderIndex(client, args.projectId);
        if (!folders.ok) return folders.output;
        const start = (request.page - 1) * request.pageSize;
        const pageRows = confirmed.slice(start, start + request.pageSize).map((row) => withPath(row, folders.index, versioned));
        const built = buildPage(pageRows, confirmed.length, request);
        const hasMore = confirmed.length > start + request.pageSize;
        const note = complete
            ? ''
            : ` The search stopped after checking ${scanned} cases without reaching the end of the project, so there may be more matches than counted; narrow it with folderId, status or a longer sourceIdPrefix.`;
        return renderRows({
                    ...built,
                    hasMore,
                    more: (hasMore ? `Showing ${pageRows.length} of ${complete ? '' : 'at least '}${confirmed.length}. Ask for page ${request.page + 1} to see more.` : built.more) + note,
                    scan: { checked: scanned, complete },
        });
    },
});

/** The one case holding exactly this source ID — none and several are told apart (FR-3). */
const resolveBySource = async (
    client: QcLinkClient,
    projectId: string,
    sourceId: string,
    sourceRepo?: string
): Promise<{ ok: true; id: string } | { ok: false; output: ToolOutput }> => {
    const label = sourceLabel(sourceId);
    const found: Row[] = [];
    if (client.supports('caseSourceId')) {
        // Contract 2.24: QC-Link finds the case by its source ID (134 AC-4.3).
        const answer = await client.get(`/projects/${projectId}/test-cases`, { sourceId, sourceRepo, page: 1, limit: SCAN_PAGE_SIZE });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        found.push(...unwrapCollection(answer.data).items.map((row) => (row ?? {}) as Row).filter((row) => row.isDeleted !== true));
    } else {
        for (let page = 1; page <= SCAN_PAGES_MAX; page++) {
            const answer = await client.get(`/projects/${projectId}/test-cases`, { labels: label, page, limit: SCAN_PAGE_SIZE });
            if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
            const { items, total } = unwrapCollection(answer.data);
            found.push(...confirmedBySource(items, label));
            if (items.length === 0 || page * SCAN_PAGE_SIZE >= total) break;
        }
    }
    if (found.length === 0) return { ok: false, output: refusal({ kind: 'not_found', message: `No test case in this project has the source ID ${sourceId}.` }) };
    if (found.length > 1) {
        const keys = found.map((row) => (typeof row.key === 'string' ? row.key : String(row.id))).join(', ');
        return { ok: false, output: refusal({ kind: 'conflict', message: `Source ID ${sourceId} is held by ${found.length} cases (${keys}); it should identify one. Read one of them by key.` }) };
    }
    return { ok: true, id: String(found[0]?.id) };
};

type MarkedStep = Record<string, unknown> & { sharedStep?: { id: string } };

/** Give each group-derived step `{id, name}`; names come from one group-list read, and if it fails the mark stays `{id}` with the reason. */
const nameSharedSteps = async (client: QcLinkClient, projectId: string, steps: unknown): Promise<unknown> => {
    if (!Array.isArray(steps)) return steps;
    const list = steps as MarkedStep[];
    if (!list.some((step) => step.sharedStep !== undefined)) return steps;
    const groups = await loadGroups(client, projectId);
    const names = groups.ok ? namesById(groups.library.all) : undefined;
    const note = groups.ok ? undefined : `group names unavailable: ${groups.reason}`;
    return list.map((step) => {
        if (step.sharedStep === undefined) return step;
        const name = names?.get(step.sharedStep.id);
        return {
            ...step,
            sharedStep: { id: step.sharedStep.id, ...(name !== undefined ? { name } : {}), ...(names === undefined && note !== undefined ? { note } : {}) },
        };
    });
};

export const getTestCase = defineTool({
    name: 'get_test_case',
    description:
        'Read one test case in full, as its author wrote it: title, sourceId, labels, preconditions, description, steps in order, expected result, priority, status, automation status, full folderPath, custom-field values by field name, the requirements it covers and the issues linked to it; on QC-Link API contract 2.25 or newer also where it came from (sourceDocumentPath, sourceArea, sourceSurface, sourceDeclaredStatus, sourceRationale, sourceBlockedBy; null when unset). Use when you need to know what a test actually does, or to compare a case with its source file. Give exactly one of: the case\'s key (such as ECOM-142), its id, or its sourceId (such as TC-ACH-001).',
    schema: z.object({
        projectId: z.string().min(1),
        testCaseId: z.string().min(1).optional().describe('The case\'s identifier, as returned by list_test_cases.'),
        key: z.string().trim().min(1).max(100).optional().describe('The case\'s key, such as ECOM-142.'),
        sourceId: z.string().trim().min(1).max(80).optional().describe('The ID in the source repository, such as TC-ACH-001.'),
        sourceRepo: z.string().trim().min(1).max(200).optional().describe('With sourceId: the repository it belongs to (QC-Link contract 2.24 or newer).'),
    }),
    run: async (client, args) => {
        if (args.sourceRepo !== undefined) {
            if (args.sourceId === undefined) return invalidArguments('sourceRepo is given with sourceId, to say which repository the source ID belongs to.');
            if (!client.supports('caseSourceId')) {
                return unsupported(`This QC-Link cannot narrow a lookup by source repository (sourceRepo; ${describeFeature('caseSourceId')}). Read by sourceId alone.`);
            }
        }
        // Arguments come from a model: none, or more than one, is an invented request, not a guess to resolve.
        if ([args.testCaseId, args.key, args.sourceId].filter((v) => v !== undefined).length !== 1) {
            return refusal({
                kind: 'invalid_arguments',
                message: 'Give exactly one of testCaseId, key or sourceId: the key (such as ECOM-142) or source ID (such as TC-ACH-001) if you have one, otherwise the id from list_test_cases.',
            });
        }
        let answer;
        if (args.key !== undefined) {
            if (!client.supports('testCaseByKey')) {
                return unsupported(
                    `This QC-Link cannot read a test case by its key (${describeFeature('testCaseByKey')}). Find the case with list_test_cases and a sourceId or search term, then read it by id.`
                );
            }
            answer = await client.get(`/projects/${args.projectId}/test-cases/by-key/${encodeURIComponent(args.key)}`);
        } else {
            let id = args.testCaseId;
            if (args.sourceId !== undefined) {
                const resolved = await resolveBySource(client, args.projectId, args.sourceId, args.sourceRepo);
                if (!resolved.ok) return resolved.output;
                id = resolved.id;
            }
            answer = await client.get(`/projects/${args.projectId}/test-cases/${id}`);
        }
        if (!answer.ok) return refusal(answer.failure);

        const raw = (unwrap<unknown>(answer.data) ?? {}) as Row;
        const detail = toTestCaseDetail(raw);

        const folders = await loadFolderIndex(client, args.projectId);
        if (!folders.ok) return folders.output;
        const defs = await loadFieldDefinitions(client, args.projectId);
        if (!defs.ok) return defs.output;
        const caseId = typeof raw.id === 'string' ? raw.id : undefined;
        // Contract 2.23: the case carries its own issues; no read of the project's issues (FR-3).
        const ownIssues = client.supports('caseIssues') && Array.isArray(raw.issues) ? raw.issues : undefined;
        const issues =
            ownIssues !== undefined
                ? ({ ok: true, found: { issues: ownIssues.map(toIssueSummary), scanned: ownIssues.length, truncated: false } } as const)
                : caseId === undefined
                  ? undefined
                  : await findIssuesOfCase(client, args.projectId, caseId);
        if (issues && !issues.ok) return issues.output;

        // Shared step marks (135 FR-6): a group's name needs one read of the group list, made only when a mark exists.
        const named = await nameSharedSteps(client, args.projectId, detail.steps);

        return boundResponse(
            JSON.stringify(
                {
                    ...detail,
                    steps: named,
                    // Contract 2.25 (135 FR-8): where the case came from, under QC-Link's names; absent below 2.25.
                    ...(client.supports('caseProvenance') ? provenanceOf(raw) : {}),
                    folderPath: folders.index.pathOf(typeof detail.folderId === 'string' ? detail.folderId : undefined) ?? null,
                    ...nameCustomValues(raw.customProperties, defs.byKey),
                    linkedIssues: issues?.found.issues ?? [],
                    ...(issues?.found.truncated
                        ? { linkedIssuesNote: `Only the first ${issues.found.scanned} of the project's issues were checked, so this list may be incomplete.` }
                        : {}),
                },
                null,
                2
            )
        );
    },
});
