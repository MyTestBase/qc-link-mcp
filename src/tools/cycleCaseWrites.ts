import { z } from 'zod';
import { describeFeature } from '../client/version.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { toCycleSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { unsupported } from './helpers.js';
import { defineWriteTool, invalidArguments, refusal, type ToolRefusal } from './types.js';

/**
 * Feature 129 (spec 0.4.0, FR-7) — the cases of a cycle: choosing some of them to copy, and adding or
 * removing cases of an open cycle.
 */

/** More than this many keys in one call is refused at the boundary (AC-7.7). */
export const MAX_KEYS_PER_CALL = 100;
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

const keyList = z.array(z.string().trim().min(1).max(100)).max(MAX_KEYS_PER_CALL);

export const updateTestCycleCases = defineWriteTool({
    name: 'update_test_cycle_cases',
    description:
        'CHANGES QC-LINK: add cases to, and/or take cases out of (drop), an open test cycle, by case key (such as ECOM-142). Use to trim a copy made with duplicate_test_cycle to the cases you want to run, or to add a case to a cycle. A closed cycle cannot be changed. A case that already has a result in the cycle is never dropped, and dropping more than one case is only previewed until you repeat the call with confirmDropCount set to the count shown. Dropping a case takes it out of this cycle only; it does not delete the case.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        addTestCaseKeys: keyList.optional().describe('Case keys to add to the cycle, up to 100.'),
        dropTestCaseKeys: keyList.optional().describe('Case keys to take out of the cycle, up to 100. Cases that have a result cannot be dropped.'),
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
        if (add.length === 0 && remove.length === 0) {
            return invalidArguments('Give addTestCaseKeys, dropTestCaseKeys, or both: there is nothing to change.');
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
        const report = { added: toAdd, removed: toRemove, alreadyInCycle, notInCycle, notFound: resolved.notFound };

        // 129 FR-7 AC-7.3 / TD-12: the API would drop a manual result together with its case.
        const withResults = toRemove.filter((key) => inCycle.get(resolved.ids.get(key) as string)?.hasResult);
        if (withResults.length > 0) {
            return refusal({
                kind: 'case_has_result',
                message: `${withResults.join(', ')} already ${withResults.length === 1 ? 'has' : 'have'} a result in this cycle, and a result is never removed. Nothing was changed. Take the other cases out, or make a copy of the cycle and trim that.`,
            });
        }

        if (toAdd.length === 0 && toRemove.length === 0) {
            return JSON.stringify({ changed: false, ...report, note: 'The cycle already holds that set of cases; nothing was changed.' }, null, 2);
        }

        const next = new Set(inCycle.keys());
        for (const key of toAdd) next.add(resolved.ids.get(key) as string);
        for (const key of toRemove) next.delete(resolved.ids.get(key) as string);
        if (next.size === 0) {
            return invalidArguments('That would leave the cycle with no cases. Keep at least one case.');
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
