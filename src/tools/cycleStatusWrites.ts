import { z } from 'zod';
import { toCycleSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { CONFIRM_ABOVE } from './cycleWrites.js';
import { isResolved, MAX_KEYS_PER_CALL, resolveCaseKeys } from './cycleCaseWrites.js';
import { defineWriteTool, refusal } from './types.js';

/**
 * Feature 129 — changing a cycle's status and duplicating a cycle.
 *
 * Both do what the QC-Link web app does for the same user, and nothing more (hard rule 4).
 */

/** The five statuses the web app offers. `closed` is stored by QC-Link but is not in the API's own list (129 TD-1). */
export const CYCLE_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled', 'closed'] as const;
const REOPENED_TO = new Set(['planned', 'in_progress']);

const cyclePath = (projectId: string, cycleId: string): string => `/projects/${projectId}/test-cycles/${cycleId}`;

const row = (body: unknown): Record<string, unknown> => (unwrap<unknown>(body) ?? {}) as Record<string, unknown>;

export const updateTestCycleStatus = defineWriteTool({
    name: 'update_test_cycle_status',
    description:
        'CHANGES QC-LINK: move a test cycle to planned, in_progress, completed, cancelled or closed. Use when the user asks to start, finish, cancel or close a round of testing. A closed cycle can no longer be changed (the QC-Link web app refuses too), so confirm with the user before closing. Reopening a completed cycle is allowed; the answer says whether QC-Link moved its iteration. Changes only the status — to add results use record_test_results; to make a copy of a cycle use duplicate_test_cycle.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        status: z.enum(CYCLE_STATUSES).describe('The status to move the cycle to.'),
    }),
    run: async (client, args) => {
        const path = cyclePath(args.projectId, args.cycleId);
        const before = await client.get(path);
        if (!before.ok) return refusal(before.failure);
        const current = toCycleSummary(row(before.data));

        // 129 FR-2: refused before anything is sent — the API does not refuse this itself.
        if (current.status === 'closed') {
            return refusal({
                kind: 'closed_cycle',
                message: `The cycle "${current.name ?? args.cycleId}" is closed, and a closed cycle cannot be changed (the QC-Link web app refuses it too). Nothing was changed.`,
            });
        }

        if (current.status === args.status) {
            return JSON.stringify(
                {
                    changed: false,
                    cycle: { id: current.id, name: current.name, status: current.status, iteration: current.iteration },
                    note: `The cycle was already ${args.status}; nothing was changed.`,
                },
                null,
                2
            );
        }

        const updated = await client.put(path, { status: args.status });
        if (!updated.ok) return refusal(updated.failure);

        // 129 FR-1 AC-1.6 / TD-4: the iteration is reported as QC-Link holds it, never computed or sent.
        const reopened = current.status === 'completed' && REOPENED_TO.has(args.status);
        let iterationAfter = toCycleSummary(row(updated.data)).iteration;
        if (reopened) {
            const reread = await client.get(path);
            iterationAfter = reread.ok ? toCycleSummary(row(reread.data)).iteration : undefined;
        }

        const iteration: Record<string, unknown> = { before: current.iteration, after: iterationAfter ?? current.iteration };
        let note: string | undefined;
        if (reopened) {
            const moved = iterationAfter !== undefined && current.iteration !== undefined && iterationAfter !== current.iteration;
            iteration.moved = moved;
            note = moved
                ? `The cycle was reopened and QC-Link moved its iteration from ${current.iteration} to ${iterationAfter}.`
                : 'The cycle was reopened. QC-Link did not change its iteration — this QC-Link does not do that yet.';
        }

        return JSON.stringify(
            {
                changed: true,
                cycle: { id: current.id, name: current.name, previousStatus: current.status, status: args.status },
                iteration,
                ...(note ? { note } : {}),
            },
            null,
            2
        );
    },
});

export const duplicateTestCycle = defineWriteTool({
    name: 'duplicate_test_cycle',
    description:
        'CHANGES QC-LINK: make a copy of a test cycle — by default the same cases and configurations, a new planned cycle without any results — and name the copy for the work you are doing (for example "Regression – payments sprint 14"); the name is required and is never invented. To copy only some of the cycle\'s cases, give their keys in testCaseKeys. A cycle of more than 50 cases is only previewed until you repeat the call with confirmCaseCount set to the count shown. A closed cycle can be copied. Use when the user asks to rerun or duplicate a cycle; to change a cycle\'s status use update_test_cycle_status.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1).describe('The cycle to copy.'),
        name: z.string().trim().min(1).max(200).describe('The copy\'s name — name it for the task you are carrying out.'),
        testCaseKeys: z
            .array(z.string().trim().min(1).max(100))
            .max(MAX_KEYS_PER_CALL)
            .optional()
            .describe('Copy only these cases of the cycle (case keys such as ECOM-142); keys that are not in the cycle are reported and skipped. Leave out to copy every case.'),
        confirmCaseCount: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe('Repeat the call with the case count the preview showed to create the copy.'),
    }),
    run: async (client, args) => {
        const original = await client.get(cyclePath(args.projectId, args.cycleId));
        if (!original.ok) return refusal(original.failure);
        const source = row(original.data);
        const summary = toCycleSummary(source);

        const executions = await client.get(`${cyclePath(args.projectId, args.cycleId)}/executions`);
        if (!executions.ok) return refusal(executions.failure);
        const { items } = unwrapCollection(executions.data);

        // A case has one execution per data row and per configuration, so its id repeats; the backend
        // refuses a list with repeats, and the web app sends each case once.
        let caseIds = [
            ...new Set(items.map((item) => (item as Record<string, unknown>).testCaseId).filter((id): id is string => typeof id === 'string')),
        ];
        const configurationIds = Array.isArray(source.configurationIds)
            ? (source.configurationIds as unknown[]).filter((id): id is string => typeof id === 'string')
            : [
                  ...new Set(
                      items.map((item) => (item as Record<string, unknown>).configurationId).filter((id): id is string => typeof id === 'string')
                  ),
              ];

        if (caseIds.length === 0) {
            return refusal({
                kind: 'no_match',
                message: `The cycle "${summary.name ?? args.cycleId}" holds no cases, so there is nothing to copy. No cycle was created.`,
            });
        }

        // 129 FR-3 AC-3.9 / AC-3.10: copy only the cases whose keys were given, and say which were not in the cycle.
        const skipped: { notInCycle: string[]; notFound: string[] } = { notInCycle: [], notFound: [] };
        const wanted = [...new Set(args.testCaseKeys ?? [])];
        if (wanted.length > 0) {
            const resolved = await resolveCaseKeys(client, args.projectId, wanted);
            if (!isResolved(resolved)) return resolved;
            const held = new Set(caseIds);
            const chosen = wanted.filter((key) => resolved.ids.has(key) && held.has(resolved.ids.get(key) as string));
            skipped.notInCycle = wanted.filter((key) => resolved.ids.has(key) && !held.has(resolved.ids.get(key) as string));
            skipped.notFound = [...resolved.notFound];
            if (chosen.length === 0) {
                return refusal({
                    kind: 'no_match',
                    message: `None of the given keys is a case of the cycle "${summary.name ?? args.cycleId}"${skipped.notFound.length > 0 ? ` (no such case: ${skipped.notFound.join(', ')})` : ''}. No cycle was created.`,
                });
            }
            caseIds = chosen.map((key) => resolved.ids.get(key) as string);
        }

        if (caseIds.length > CONFIRM_ABOVE && args.confirmCaseCount !== caseIds.length) {
            return JSON.stringify(
                {
                    created: false,
                    preview: true,
                    original: { id: summary.id, name: summary.name },
                    caseCount: caseIds.length,
                    ...(wanted.length > 0 ? skipped : {}),
                    next: `Nothing was created. Repeat the call with confirmCaseCount: ${caseIds.length} to create "${args.name}" with these ${caseIds.length} cases.`,
                },
                null,
                2
            );
        }

        const created = await client.post(`/projects/${args.projectId}/test-cycles`, {
            name: args.name,
            ...(typeof source.description === 'string' ? { description: source.description } : {}),
            startDate: source.startDate,
            endDate: source.endDate,
            testCaseIds: caseIds,
            ...(configurationIds.length > 0 ? { configurationIds } : {}),
            ...(typeof source.ownerId === 'string' ? { ownerId: source.ownerId } : {}),
        });
        if (!created.ok) return refusal(created.failure);

        return JSON.stringify(
            {
                created: true,
                original: { id: summary.id, name: summary.name, status: summary.status },
                copy: toCycleSummary(row(created.data)),
                caseCount: caseIds.length,
                configurationCount: configurationIds.length,
                ...(wanted.length > 0 ? skipped : {}),
            },
            null,
            2
        );
    },
});
