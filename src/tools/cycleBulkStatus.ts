import { createHash } from 'node:crypto';
import { z } from 'zod';
import { cycleTotals, toCycleSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { loadFolderIndex } from './caseSupport.js';
import { unsupported } from './helpers.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';

/**
 * Feature 150 (spec 0.2.1) FR-4 — one result for every execution of an open cycle that matches a filter,
 * previewed first and applied only on a count-and-fingerprint confirmation, through QC-Link's own bulk route.
 */
export const MAX_BULK_STATUS = 1000;

const fingerprintOf = (ids: readonly string[]): string => createHash('sha256').update([...ids].sort().join(',')).digest('hex').slice(0, 12);

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

export const setCycleResultsByFilter = defineWriteTool({
    name: 'set_cycle_results_by_filter',
    description:
        'CHANGES QC-LINK: give one result (pass, fail, skipped or blocked) to every manual case of an open test cycle that matches a filter, such as "everything in folder F that has not been run" marked skipped. Previewed first: the call lists the count and some keys and changes nothing until you repeat it with confirmCount and fingerprint from the preview. Cases that already have a result are left alone unless includeRecorded is true. Automated results are never touched and are counted as skipped over. Up to 1,000 per call; a closed cycle cannot be changed. For results that differ per case use record_test_results.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        status: z.enum(['pass', 'fail', 'skipped', 'blocked']).describe('The result to give every matching case.'),
        notes: z.string().max(5000).optional().describe('Why, shown on every result this call writes.'),
        folderId: z.string().min(1).optional().describe('Only cases in this folder and everything beneath it.'),
        assigneeId: z.string().min(1).optional().describe('Only executions assigned to this user id.'),
        currentStatus: z.enum(['not_executed', 'pass', 'fail', 'skipped', 'blocked']).optional().describe('Only executions in this status now. Default not_executed, or every status when includeRecorded is true.'),
        includeRecorded: z.boolean().optional().describe('Also overwrite cases that already have a result (each is kept as an earlier attempt).'),
        confirmCount: z.number().int().min(1).optional().describe('The number of cases the preview showed.'),
        fingerprint: z.string().min(4).max(64).optional().describe('The fingerprint the preview showed; refused if the matching set changed since.'),
    }),
    run: async (client, args) => {
        if (args.status === 'blocked' && !client.supports('resultBlocked')) {
            return unsupported(`"blocked" is not an outcome this QC-Link has (${describeFeature('resultBlocked')}). Use pass, fail or skipped. Nothing was sent.`);
        }
        const cyclePath = `/projects/${args.projectId}/test-cycles/${args.cycleId}`;
        const cycle = await client.get(cyclePath);
        if (!cycle.ok) return refusal(cycle.failure);
        const summary = toCycleSummary(unwrap(cycle.data));
        if (summary.status === 'closed') {
            return refusal({
                kind: 'closed_cycle',
                message: `The cycle "${summary.name ?? args.cycleId}" is closed, and the results of a closed cycle cannot be changed. Nothing was changed. Use an open cycle or a copy made with duplicate_test_cycle.`,
            });
        }

        let folderPath: string[] | undefined;
        let folders: Awaited<ReturnType<typeof loadFolderIndex>> | undefined;
        if (args.folderId !== undefined) {
            folders = await loadFolderIndex(client, args.projectId);
            if (!folders.ok) return folders.output;
            folderPath = folders.index.pathOf(args.folderId);
            if (folderPath === undefined) return invalidArguments(`Folder ${args.folderId} is not in this project. Nothing was changed.`);
        }

        const executions = await client.get(`${cyclePath}/executions`);
        if (!executions.ok) return refusal(executions.failure);

        // `includeRecorded` widens the default to every status; an explicit currentStatus always narrows.
        const wanted = args.currentStatus ?? (args.includeRecorded === true ? undefined : 'not_executed');
        const matched: Array<{ id: string; key: string }> = [];
        let automatedSkipped = 0;
        let recordedSkipped = 0;
        for (const item of unwrapCollection(executions.data).items) {
            const row = (item ?? {}) as Record<string, unknown>;
            const id = text(row.id);
            if (id === undefined) continue;
            const testCase = (row.testCase ?? {}) as Record<string, unknown>;
            if (folderPath !== undefined && folders?.ok) {
                const rowPath = folders.index.pathOf(text(testCase.folderId) ?? text((testCase.folder as Record<string, unknown> | undefined)?.id));
                if (rowPath === undefined || folderPath.some((name, i) => rowPath[i] !== name)) continue;
            }
            if (args.assigneeId !== undefined && text(row.assigneeId) !== args.assigneeId && text((row.assignee as Record<string, unknown> | undefined)?.id) !== args.assigneeId) continue;
            if (row.source === 'automated') {
                automatedSkipped++;
                continue;
            }
            const status = text(row.status) ?? 'not_executed';
            if (wanted !== undefined && status !== wanted) {
                if (status !== 'not_executed') recordedSkipped++;
                continue;
            }
            matched.push({ id, key: text(testCase.key) ?? id });
        }

        const left = { automatedLeftAlone: automatedSkipped, alreadyRecordedLeftAlone: recordedSkipped };
        if (matched.length === 0) {
            return JSON.stringify({ changed: false, matched: 0, ...left, note: 'No execution matches that filter; nothing was changed.' }, null, 2);
        }
        if (matched.length > MAX_BULK_STATUS) {
            return invalidArguments(`That filter matches ${matched.length} executions, more than the ${MAX_BULK_STATUS} one call may change. Nothing was changed. Narrow it with folderId or assigneeId.`);
        }

        const ids = matched.map((m) => m.id);
        const fingerprint = fingerprintOf(ids);
        if (args.confirmCount !== matched.length || args.fingerprint !== fingerprint) {
            const stale = args.confirmCount !== undefined || args.fingerprint !== undefined;
            return JSON.stringify(
                {
                    changed: false,
                    preview: true,
                    ...(stale ? { changedSincePreview: true } : {}),
                    willSet: args.status,
                    matched: matched.length,
                    sampleKeys: matched.slice(0, 10).map((m) => m.key),
                    ...left,
                    countedBy: 'one execution row of a manual case: a case with several configurations counts once per configuration',
                    fingerprint,
                    next: stale
                        ? `Nothing was changed: what matches is not what the preview showed (now ${matched.length}). Review it and repeat with confirmCount: ${matched.length} and fingerprint: "${fingerprint}".`
                        : `Nothing was changed. Repeat the call with confirmCount: ${matched.length} and fingerprint: "${fingerprint}" to set ${args.status} on these ${matched.length} cases in "${summary.name ?? args.cycleId}".`,
                },
                null,
                2
            );
        }

        const answer = await client.post(`${cyclePath}/executions/bulk-update`, {
            executionIds: ids,
            status: args.status,
            ...(args.notes !== undefined ? { notes: args.notes } : {}),
        });
        if (!answer.ok) return refusal(answer.failure);

        const after = await client.get(cyclePath);
        const totals = after.ok ? cycleTotals(unwrap(after.data)) : undefined;
        return JSON.stringify(
            {
                changed: true,
                set: args.status,
                count: matched.length,
                ...left,
                cycleCounts: totals?.counts ?? 'not available - read the cycle with get_test_cycle',
            },
            null,
            2
        );
    },
});
