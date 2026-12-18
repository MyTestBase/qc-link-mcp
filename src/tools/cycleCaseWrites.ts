import { createHash } from 'node:crypto';
import { z } from 'zod';
import { malformedResponse } from '../client/errors.js';
import { describeFeature } from '../client/version.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { toCycleSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { unsupported } from './helpers.js';
import { labelsOf } from './caseSupport.js';
import { defineWriteTool, invalidArguments, refusal, type ToolRefusal } from './types.js';

/**
 * Feature 129 (spec 0.4.0, FR-7) — the cases of a cycle: choosing some of them to copy, and adding or
 * removing cases of an open cycle.
 */

/** On a QC-Link without the batch lookup, more than this many keys in one list is refused (AC-7.7, 150 AC-1.3). */
export const MAX_KEYS_PER_CALL = 100;
/** Feature 150 FR-1 (AC-1.4): the most keys one call carries when QC-Link resolves many keys in one request. */
export const MAX_KEYS_WITH_BATCH_LOOKUP = 200;
const KEY_LOOKUP_BATCH = 5;

export interface ResolvedKeys {
    /** The case id of each key that matched a case. */
    readonly ids: ReadonlyMap<string, string>;
    readonly notFound: readonly string[];
}

/**
 * Resolve case keys to ids, a few at a time. Only "no such case" is a result; any other failure is a
 * refusal the caller must see, and nothing has been changed by then.
 */
export const resolveCaseKeys = async (
    client: QcLinkWriteClient,
    projectId: string,
    keys: readonly string[]
): Promise<ResolvedKeys | ToolRefusal> => {
    // Feature 150 FR-1: one request for all the keys when QC-Link has the lookup (contract 2.50); otherwise one per key.
    if (keys.length > 0 && client.supports('testCaseKeysBatch')) {
        const batchIds = new Map<string, string>();
        for (let at = 0; at < keys.length; at += MAX_KEYS_WITH_BATCH_LOOKUP) {
            const answer = await client.post(`/projects/${projectId}/test-cases/by-keys`, { keys: keys.slice(at, at + MAX_KEYS_WITH_BATCH_LOOKUP) });
            if (!answer.ok) return refusal(answer.failure);
            const body = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
            // A 200 without the two lists is a protocol fault, never "nothing was found" (hard rule 5).
            if (!Array.isArray(body.found) || !Array.isArray(body.notFound)) return refusal(malformedResponse('a list of found and not-found case keys'));
            // Only keys that were asked for count: a key the server volunteers must never reach a cycle.
            const asked = new Set(keys.slice(at, at + MAX_KEYS_WITH_BATCH_LOOKUP));
            for (const entry of body.found) {
                const row = (entry ?? {}) as Record<string, unknown>;
                if (typeof row.key === 'string' && typeof row.id === 'string' && asked.has(row.key)) batchIds.set(row.key, row.id);
            }
        }
        const batchMissing = keys.filter((key) => !batchIds.has(key));
        return { ids: batchIds, notFound: batchMissing };
    }
    if (keys.length > 0 && !client.supports('testCaseByKey')) {
        return unsupported(`This QC-Link cannot look up test cases by key (${describeFeature('testCaseByKey')}).`);
    }
    const ids = new Map<string, string>();
    const notFound: string[] = [];
    for (let at = 0; at < keys.length; at += KEY_LOOKUP_BATCH) {
        const batch = keys.slice(at, at + KEY_LOOKUP_BATCH);
        const answers = await Promise.all(
            batch.map((key) => client.get(`/projects/${projectId}/test-cases/by-key/${encodeURIComponent(key)}`))
        );
        for (const [index, answer] of answers.entries()) {
            const key = batch[index] as string;
            if (answer.ok) {
                const id = ((unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>).id;
                if (typeof id === 'string') ids.set(key, id);
                else notFound.push(key);
            } else if (answer.failure.kind === 'not_found') {
                notFound.push(key);
            } else {
                return refusal(answer.failure);
            }
        }
    }
    return { ids, notFound };
};

export const isResolved = (value: ResolvedKeys | ToolRefusal): value is ResolvedKeys => !('refused' in value);

/** Feature 150 FR-2 (AC-2.3): the most cases one selection may add in one call. */
export const MAX_SELECTION = 1000;
const SELECTION_PAGE = 100;

const selection = z
    .object({
        folderId: z.string().min(1).optional().describe('This folder and everything beneath it.'),
        label: z.string().trim().min(1).max(100).optional().describe('Cases holding exactly this label.'),
        sourceId: z.string().trim().min(1).max(80).optional().describe('The case with exactly this source ID.'),
        sourceIdPrefix: z.string().trim().min(1).max(80).optional().describe('Cases whose source ID starts with this.'),
        sourceRepo: z.string().trim().min(1).max(200).optional().describe('Cases from this source repository (QC-Link 2.24 or newer).'),
        status: z.string().trim().min(1).max(40).optional().describe('Cases with this case status, such as approved.'),
        priority: z.string().trim().min(1).max(40).optional(),
        search: z.string().trim().min(1).max(200).optional().describe('Matches case titles, keys and descriptions.'),
    })
    .refine((value) => Object.values(value).some((v) => v !== undefined), 'select needs at least one filter.');

interface SelectedCases {
    readonly ids: ReadonlyMap<string, string>;
}

/** Read the cases a selection matches, every page, refusing instead of returning a count that may be short. */
const selectCases = async (
    client: QcLinkWriteClient,
    projectId: string,
    select: z.infer<typeof selection>
): Promise<SelectedCases | ToolRefusal> => {
    const bySource = select.sourceId !== undefined || select.sourceIdPrefix !== undefined || select.sourceRepo !== undefined;
    if (bySource && !client.supports('caseSourceId')) {
        return unsupported(`This QC-Link cannot select cases by source id or repository (${describeFeature('caseSourceId')}). Use folderId, label, status, priority or search.`);
    }
    const query: Record<string, string | number | undefined> = {
        folderId: select.folderId,
        status: select.status,
        priority: select.priority,
        search: select.search,
        sourceId: select.sourceId,
        sourceIdPrefix: select.sourceIdPrefix,
        sourceRepo: select.sourceRepo,
        // QC-Link's label filter is a substring match; the exact test is made below.
        labels: select.label,
        // A unique sort: QC-Link's default (newest first) ties for cases created together, and offset pages over ties can skip rows.
        sortBy: 'id',
        sortOrder: 'ASC',
    };
    const found = new Map<string, string>();
    for (let page = 1; ; page++) {
        const answer = await client.get(`/projects/${projectId}/test-cases`, { ...query, page, limit: SELECTION_PAGE });
        if (!answer.ok) return refusal(answer.failure);
        const { items, total } = unwrapCollection(answer.data);
        if (total > MAX_SELECTION && select.label === undefined) {
            return invalidArguments(`That selection matches ${total} cases, more than the ${MAX_SELECTION} one call may add. Nothing was changed. Narrow it with another filter.`);
        }
        for (const item of items) {
            const row = (item ?? {}) as Record<string, unknown>;
            if (row.isDeleted === true || typeof row.id !== 'string') continue;
            if (select.label !== undefined && !labelsOf(row).includes(select.label)) continue;
            found.set(row.id, typeof row.key === 'string' ? row.key : row.id);
        }
        if (found.size > MAX_SELECTION) {
            return invalidArguments(`That selection matches more than ${MAX_SELECTION} cases, more than one call may add. Nothing was changed. Narrow it with another filter.`);
        }
        if (items.length === 0 || page * SELECTION_PAGE >= total) break;
        if (page >= Math.ceil((MAX_SELECTION + SELECTION_PAGE) / SELECTION_PAGE) + 1) {
            return invalidArguments('That selection could not be read to the end, so its count would be a guess. Nothing was changed. Narrow it with another filter.');
        }
    }
    return { ids: found };
};

const fingerprintOf = (ids: readonly string[]): string => createHash('sha256').update([...ids].sort().join(',')).digest('hex').slice(0, 12);

const keyList = z.array(z.string().trim().min(1).max(100)).max(MAX_KEYS_WITH_BATCH_LOOKUP);

export const updateTestCycleCases = defineWriteTool({
    name: 'update_test_cycle_cases',
    description:
        'CHANGES QC-LINK: add cases to, and/or take cases out of (drop), an open test cycle, by case key (such as ECOM-142), or add every case matching a selection (select: folder, label, source id, status, priority, title text; up to 1,000, previewed and confirmed by count first). Use to trim a copy made with duplicate_test_cycle to the cases you want to run, or to add a case to a cycle. A closed cycle cannot be changed. A case that already has a result in the cycle is never dropped, and dropping more than one case is only previewed until you repeat the call with confirmDropCount set to the count shown. Dropping a case takes it out of this cycle only; it does not delete the case.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        addTestCaseKeys: keyList.optional().describe('Case keys to add to the cycle, up to 100 (up to 200 on QC-Link 2.50 or newer).'),
        dropTestCaseKeys: keyList.optional().describe('Case keys to take out of the cycle, up to 100 (up to 200 on QC-Link 2.50 or newer). Cases that have a result cannot be dropped.'),
        select: selection
            .optional()
            .describe('Add every live case matching these filters (folder, label, source id, status, priority, title text), up to 1,000. Previewed first: repeat the call with confirmAddCount and selectionFingerprint from the preview.'),
        confirmAddCount: z.number().int().min(1).optional().describe('The number of cases to add that the preview showed.'),
        selectionFingerprint: z.string().min(4).max(64).optional().describe('The fingerprint the preview showed; the call is refused if the selection changed since.'),
        confirmDropCount: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe('Repeat the call with the number of cases the preview showed to remove them.'),
    }),
    run: async (client, args) => {
        const add = [...new Set(args.addTestCaseKeys ?? [])];
        const remove = [...new Set(args.dropTestCaseKeys ?? [])];
        // Without the batch lookup each list keeps its earlier limit of 100, counted as given (150 AC-1.3); with it,
        // one call carries at most 200 keys in all (150 AC-1.4).
        const batchLookup = client.supports('testCaseKeysBatch');
        const given = Math.max(args.addTestCaseKeys?.length ?? 0, args.dropTestCaseKeys?.length ?? 0);
        if (!batchLookup && given > MAX_KEYS_PER_CALL) {
            return invalidArguments(
                `More than ${MAX_KEYS_PER_CALL} keys in one list is more than this QC-Link can look up (${describeFeature('testCaseKeysBatch')} lifts it to ${MAX_KEYS_WITH_BATCH_LOOKUP}). Nothing was sent.`
            );
        }
        if (batchLookup && add.length + remove.length > MAX_KEYS_WITH_BATCH_LOOKUP) {
            return invalidArguments(`More than ${MAX_KEYS_WITH_BATCH_LOOKUP} keys in one call. Split it into calls of ${MAX_KEYS_WITH_BATCH_LOOKUP} or fewer. Nothing was sent.`);
        }
        if (add.length === 0 && remove.length === 0 && args.select === undefined) {
            return invalidArguments('Give addTestCaseKeys, dropTestCaseKeys, select, or a combination: there is nothing to change.');
        }
        const both = add.filter((key) => remove.includes(key));
        if (both.length > 0) {
            return invalidArguments(`${both.join(', ')} ${both.length === 1 ? 'is' : 'are'} named both to add and to remove.`);
        }

        const cyclePath = `/projects/${args.projectId}/test-cycles/${args.cycleId}`;
        const cycle = await client.get(cyclePath);
        if (!cycle.ok) return refusal(cycle.failure);
        const summary = toCycleSummary(unwrap(cycle.data));
        // 129 FR-7 AC-7.5: refused before anything is sent — the API does not refuse this itself yet.
        if (summary.status === 'closed') {
            return refusal({
                kind: 'closed_cycle',
                message: `The cycle "${summary.name ?? args.cycleId}" is closed, and a closed cycle cannot be changed. Nothing was changed. To run other cases, make a copy with duplicate_test_cycle.`,
            });
        }

        const executions = await client.get(`${cyclePath}/executions`);
        if (!executions.ok) return refusal(executions.failure);
        // One case can have several executions (data rows, configurations); it has a result if any was run.
        const inCycle = new Map<string, { hasResult: boolean }>();
        for (const item of unwrapCollection(executions.data).items) {
            const row = item as Record<string, unknown>;
            if (typeof row.testCaseId !== 'string') continue;
            const ran = typeof row.status === 'string' && row.status !== 'not_executed';
            inCycle.set(row.testCaseId, { hasResult: (inCycle.get(row.testCaseId)?.hasResult ?? false) || ran });
        }

        const resolved = await resolveCaseKeys(client, args.projectId, [...add, ...remove]);
        if (!isResolved(resolved)) return resolved;

        const toAdd = add.filter((key) => resolved.ids.has(key) && !inCycle.has(resolved.ids.get(key) as string));
        const alreadyInCycle = add.filter((key) => resolved.ids.has(key) && inCycle.has(resolved.ids.get(key) as string));
        const toRemove = remove.filter((key) => resolved.ids.has(key) && inCycle.has(resolved.ids.get(key) as string));
        const notInCycle = remove.filter((key) => resolved.ids.has(key) && !inCycle.has(resolved.ids.get(key) as string));
        let selectionAdd: string[] = [];
        let selectionReport: Record<string, unknown> = {};
        let fingerprint = '';
        let sampleKeys: string[] = [];
        if (args.select !== undefined) {
            const chosen = await selectCases(client, args.projectId, args.select);
            if ('refused' in chosen) return chosen;
            const matched = [...chosen.ids.keys()];
            selectionAdd = matched.filter((id) => !inCycle.has(id));
            sampleKeys = selectionAdd.slice(0, 10).map((id) => chosen.ids.get(id) as string);
            fingerprint = fingerprintOf(selectionAdd);
            selectionReport = { selection: { matched: matched.length, alreadyInCycle: matched.length - selectionAdd.length, toAdd: selectionAdd.length } };
            if (matched.length === 0) {
                return JSON.stringify({ changed: false, ...selectionReport, note: 'That selection matches no case; nothing was changed.' }, null, 2);
            }
        }
        const report = { added: toAdd, removed: toRemove, alreadyInCycle, notInCycle, notFound: resolved.notFound, ...selectionReport };

        // 129 FR-7 AC-7.3 / TD-12: the API would drop a manual result together with its case.
        const withResults = toRemove.filter((key) => inCycle.get(resolved.ids.get(key) as string)?.hasResult);
        if (withResults.length > 0) {
            return refusal({
                kind: 'case_has_result',
                message: `${withResults.join(', ')} already ${withResults.length === 1 ? 'has' : 'have'} a result in this cycle, and a result is never removed. Nothing was changed. Take the other cases out, or make a copy of the cycle and trim that.`,
            });
        }

        if (toAdd.length === 0 && toRemove.length === 0 && selectionAdd.length === 0) {
            return JSON.stringify({ changed: false, ...report, note: 'The cycle already holds that set of cases; nothing was changed.' }, null, 2);
        }

        const next = new Set(inCycle.keys());
        for (const key of toAdd) next.add(resolved.ids.get(key) as string);
        for (const id of selectionAdd) next.add(id);
        for (const key of toRemove) next.delete(resolved.ids.get(key) as string);
        if (next.size === 0) {
            return invalidArguments('That would leave the cycle with no cases. Keep at least one case.');
        }

        // 150 FR-2 (AC-2.1, AC-2.7): a selection is previewed, and a confirmation counts only if the selection and the
        // cycle are still what the preview showed. The cycle and the selection were read in this very call.
        if (selectionAdd.length > 0 && (args.confirmAddCount !== selectionAdd.length || args.selectionFingerprint !== fingerprint)) {
            const stale = args.confirmAddCount !== undefined || args.selectionFingerprint !== undefined;
            return JSON.stringify(
                {
                    changed: false,
                    preview: true,
                    ...(stale ? { changedSincePreview: true } : {}),
                    ...selectionReport,
                    willAddFromSelection: selectionAdd.length,
                    sampleKeys,
                    caseCountAfter: next.size,
                    selectionFingerprint: fingerprint,
                    next: stale
                        ? `Nothing was changed: the selection or the cycle is not what the preview showed (now ${selectionAdd.length} to add). Review it and repeat with confirmAddCount: ${selectionAdd.length} and selectionFingerprint: "${fingerprint}".`
                        : `Nothing was changed. Repeat the call with confirmAddCount: ${selectionAdd.length} and selectionFingerprint: "${fingerprint}" to add these ${selectionAdd.length} cases to "${summary.name ?? args.cycleId}".`,
                },
                null,
                2
            );
        }

        if (toRemove.length > 1 && args.confirmDropCount !== toRemove.length) {
            return JSON.stringify(
                {
                    changed: false,
                    preview: true,
                    willRemove: toRemove,
                    willAdd: toAdd,
                    caseCountAfter: next.size,
                    next: `Nothing was changed. Repeat the call with confirmDropCount: ${toRemove.length} to remove these ${toRemove.length} cases from "${summary.name ?? args.cycleId}".`,
                },
                null,
                2
            );
        }

        const updated = await client.put(cyclePath, { testCaseIds: [...next] });
        if (!updated.ok) return refusal(updated.failure);

        return JSON.stringify(
            { changed: true, cycle: { id: summary.id, name: summary.name }, ...report, caseCount: next.size },
            null,
            2
        );
    },
});
