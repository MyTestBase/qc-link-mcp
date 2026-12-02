import { z } from 'zod';
import { cycleTotals, toCycleSummary, unwrap } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';

/** QC-Link's per-request cap on results (contract 2.11); a larger run is split by the caller. */
export const MAX_RESULTS_PER_CALL = 200;
const OUTCOMES = ['pass', 'fail', 'skipped', 'blocked'] as const;
type Outcome = (typeof OUTCOMES)[number];

const isOutcome = (value: string): value is Outcome => (OUTCOMES as readonly string[]).includes(value);

interface Sent {
    readonly originalIndex: number;
    readonly testCaseKey: string;
}

interface ItemOutcome {
    readonly index: number;
    readonly testCaseKey: string;
    readonly outcome: string;
    readonly code?: string | undefined;
    readonly message?: string | undefined;
    /** Contract 2.30: an `updated` result replaced an earlier attempt, which QC-Link keeps. */
    /** The attempt this result recorded (contract 2.30). */
    readonly executionId?: string | undefined;
    readonly supersededExecutionId?: string | undefined;
    readonly existingStatus?: string | undefined;
    readonly sentStatus?: string | undefined;
}

/**
 * The 2.30 detail of an `updated` or `conflict` outcome: the attempt it recorded, which earlier attempt it
 * replaced, and what the two statuses were.
 *
 * QC-Link puts these on each entry of the result's `matches` array (verified live against contract 2.48,
 * 2026-12-02); the contract text calls it "its match", so a single `match` object is read too. One match
 * is flattened onto the result; several are kept as a list, never silently reduced to the first.
 */
const matchFields = (item: Record<string, unknown>): Partial<ItemOutcome> & { matches?: Array<Record<string, string | undefined>> } => {
    const pick = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
    const shape = (raw: unknown): Record<string, string | undefined> => {
        const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        return {
            executionId: pick(m.executionId),
            supersededExecutionId: pick(m.supersededExecutionId),
            existingStatus: pick(m.existingStatus),
            sentStatus: pick(m.sentStatus),
        };
    };
    const list = Array.isArray(item.matches) ? item.matches : item.match !== undefined && item.match !== null ? [item.match] : [];
    if (list.length === 0) return {};
    if (list.length === 1) return shape(list[0]);
    return { matches: list.map((m) => ({ testCaseKey: pick((m as Record<string, unknown>)?.testCaseKey), ...shape(m) })) };
};

export const recordTestResults = defineWriteTool({
    name: 'record_test_results',
    description:
        'CHANGES QC-LINK: record the results of manual testing into a test cycle, by case key (such as ECOM-142): each result is pass, fail, skipped or blocked (blocked needs QC-Link API contract 2.30 or newer and is refused by name on an older one), with optional notes. Recorded as the user, marked as made through the assistant. Every result is kept as its own attempt: a case that already had a result is reported as updated, with the earlier attempt it replaced (kept, not deleted). Sending the same results again is reported as duplicate and changes nothing. Up to 200 per call; split a bigger run. Use after create_test_cycle, or for an existing cycle from list_test_cycles. The results of a closed cycle can never be changed: it is refused and nothing is recorded, so use an open cycle or a copy made with duplicate_test_cycle.',
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1),
        results: z
            .array(
                z.object({
                    testCaseKey: z.string().trim().min(1).max(100),
                    // Not an enum: a `blocked` result is refused by name per item, not by a schema error on the call.
                    status: z.string().trim().min(1).max(40),
                    notes: z.string().max(5000).optional().describe('Why it failed, or what was seen.'),
                    clientResultId: z
                        .string()
                        .min(1)
                        .max(200)
                        .optional()
                        .describe('Your own id for this result; the same id with the same content is a duplicate, not a second result.'),
                })
            )
            .min(1)
            .max(MAX_RESULTS_PER_CALL),
    }),
    run: async (client, args) => {
        const rejectedLocally: ItemOutcome[] = [];
        const sent: Sent[] = [];
        const body: Array<Record<string, unknown>> = [];

        for (const [index, result] of args.results.entries()) {
            const status = result.status.toLowerCase();
            // Feature 144 FR-1: `blocked` exists from contract 2.30. Below it the value is refused here, before
            // anything is sent, because an older QC-Link would not know it (and might record something else).
            if (status === 'blocked' && !client.supports('resultBlocked')) {
                rejectedLocally.push({
                    index,
                    testCaseKey: result.testCaseKey,
                    outcome: 'rejected',
                    code: 'STATUS_INVALID',
                    message: `"blocked" is not an outcome this QC-Link has (${describeFeature('resultBlocked')}). Use one of: pass, fail, skipped; put the blocker in notes.`,
                });
                continue;
            }
            if (!isOutcome(status)) {
                rejectedLocally.push({
                    index,
                    testCaseKey: result.testCaseKey,
                    outcome: 'rejected',
                    code: 'STATUS_INVALID',
                    message: `"${result.status}" is not an outcome QC-Link has. Use one of: ${OUTCOMES.join(', ')}.`,
                });
                continue;
            }
            sent.push({ originalIndex: index, testCaseKey: result.testCaseKey });
            body.push({
                testCaseKey: result.testCaseKey,
                status,
                ...(result.notes !== undefined ? { message: result.notes } : {}),
                ...(result.clientResultId !== undefined ? { clientResultId: result.clientResultId } : {}),
            });
        }

        if (body.length === 0) {
            return invalidArguments(
                `No result could be sent. ${rejectedLocally.map((r) => `#${r.index} ${r.testCaseKey}: ${r.message}`).join(' ')}`
            );
        }

        // 129 FR-6: a closed cycle keeps its results, in every case (owner 2026-11-03). QC-Link does not refuse
        // this itself yet (backend 130 FR-7), so the cycle is read first and a closed one refused before any
        // result is sent. A cycle that cannot be read is refused too: its status cannot be established.
        const cyclePath = `/projects/${args.projectId}/test-cycles/${args.cycleId}`;
        const before = await client.get(cyclePath);
        if (!before.ok) return refusal(before.failure);
        const state = toCycleSummary(unwrap(before.data));
        if (state.status === 'closed') {
            return refusal({
                kind: 'closed_cycle',
                message: `The cycle "${state.name ?? args.cycleId}" is closed, and the results of a closed cycle cannot be changed. Nothing was recorded. To run these cases again, use an open cycle (reopen a completed one with update_test_cycle_status) or make a copy with duplicate_test_cycle.`,
            });
        }

        const answer = await client.post(`${cyclePath}/results`, { results: body });
        if (!answer.ok) return refusal(answer.failure);

        const data = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
        const returned = Array.isArray(data.results) ? (data.results as Array<Record<string, unknown>>) : [];
        const fromQcLink: ItemOutcome[] = returned.map((item) => {
            const at = typeof item.index === 'number' ? item.index : -1;
            const origin = sent[at];
            return {
                index: origin?.originalIndex ?? at,
                testCaseKey: origin?.testCaseKey ?? '',
                outcome: typeof item.outcome === 'string' ? item.outcome : 'unknown',
                code: typeof item.code === 'string' ? item.code : undefined,
                message: typeof item.message === 'string' ? item.message : undefined,
                ...matchFields(item),
            };
        });

        const items = [...rejectedLocally, ...fromQcLink].sort((a, b) => a.index - b.index);
        const tally: Record<string, number> = {};
        for (const item of items) tally[item.outcome] = (tally[item.outcome] ?? 0) + 1;

        // The cycle's own totals after the write, so the user sees the effect and not only the receipt.
        const cycle = await client.get(cyclePath);
        const totals = cycle.ok ? cycleTotals(unwrap(cycle.data)) : undefined;

        // `conflict` (a clientResultId reused with a different status) is a problem, not a success.
        const problems = items.filter((item) => !['recorded', 'updated', 'duplicate'].includes(item.outcome)).length;
        return JSON.stringify(
            {
                sent: body.length,
                notSent: rejectedLocally.length,
                outcomes: tally,
                partial: problems > 0,
                results: items,
                cycleCounts: totals?.counts ?? 'not available - read the cycle with get_test_cycle',
                ...(totals?.disagreeingCases !== undefined ? { disagreeingCases: totals.disagreeingCases } : {}),
            },
            null,
            2
        );
    },
});
