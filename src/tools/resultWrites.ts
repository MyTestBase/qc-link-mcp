import { z } from 'zod';
import { cycleTotals, toCycleSummary, unwrap } from '../mappers/entities.js';
import { describeFeature } from '../client/version.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';

/** QC-Link's per-request cap on results (contract 2.11): the size of one request this tool sends. */
export const MAX_RESULTS_PER_CALL = 200;
/** Feature 150 FR-3 (AC-3.6): the most one call may carry; the tool splits it into requests of MAX_RESULTS_PER_CALL. */
export const MAX_RESULTS_TOTAL = 2000;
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
        'CHANGES QC-LINK: record the results of manual testing into a test cycle, by case key (such as ECOM-142): each result is pass, fail, skipped or blocked (blocked needs QC-Link API contract 2.30 or newer and is refused by name on an older one), with optional notes. Recorded as the user, marked as made through the assistant. Every result is kept as its own attempt: a case that already had a result is reported as updated, with the earlier attempt it replaced (kept, not deleted). Sending the same results again is reported as duplicate and changes nothing. Up to 2,000 per call: a run above 200 is split into requests automatically and one outcome per result is returned; if a later request fails, the earlier ones stay recorded and the answer lists what was recorded, what failed and what was not sent (sending the same run again is safe). A case key may appear once per call. Use after create_test_cycle, or for an existing cycle from list_test_cycles. The results of a closed cycle can never be changed: it is refused and nothing is recorded, so use an open cycle or a copy made with duplicate_test_cycle.',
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
            .max(MAX_RESULTS_TOTAL),
    }),
    run: async (client, args) => {
        const seenKeys = new Set<string>();
        const repeated = new Set<string>();
        for (const result of args.results) {
            if (seenKeys.has(result.testCaseKey)) repeated.add(result.testCaseKey);
            seenKeys.add(result.testCaseKey);
        }
        if (repeated.size > 0) {
            return invalidArguments(
                `${[...repeated].join(', ')} ${repeated.size === 1 ? 'appears' : 'appear'} more than once. Nothing was sent: give each case once per call (send a later attempt in a separate call).`
            );
        }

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

        // Feature 150 FR-3: one request per MAX_RESULTS_PER_CALL results, in order, stopping at the first one that
        // fails. Results already recorded stay recorded; sending the same run again reports them as duplicates.
        const fromQcLink: ItemOutcome[] = [];
        let failedAt: { chunkStart: number; reason: string; message: string } | undefined;
        for (let start = 0; start < body.length; start += MAX_RESULTS_PER_CALL) {
            const chunk = body.slice(start, start + MAX_RESULTS_PER_CALL);
            const answer = await client.post(`${cyclePath}/results`, { results: chunk });
            if (!answer.ok) {
                if (start === 0) return refusal(answer.failure);
                failedAt = { chunkStart: start, reason: answer.failure.kind, message: answer.failure.message };
                break;
            }
            const data = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
            const returned = Array.isArray(data.results) ? (data.results as Array<Record<string, unknown>>) : [];
            for (const item of returned) {
                const local = typeof item.index === 'number' ? item.index : -1;
                const origin = local >= 0 ? sent[start + local] : undefined;
                fromQcLink.push({
                    index: origin?.originalIndex ?? -1,
                    testCaseKey: origin?.testCaseKey ?? '',
                    outcome: typeof item.outcome === 'string' ? item.outcome : 'unknown',
                    code: typeof item.code === 'string' ? item.code : undefined,
                    message: typeof item.message === 'string' ? item.message : undefined,
                    ...matchFields(item),
                });
            }
        }
        // After a failed request: its own rows are `failed` (the server may or may not have committed them), and
        // every later row is `not_sent`. The earlier requests' rows stay as QC-Link reported them.
        const failedRows = new Set<number>();
        const afterFailure: ItemOutcome[] =
            failedAt === undefined
                ? []
                : sent.slice(failedAt.chunkStart).map((origin, offset) => {
                      const inFailedRequest = offset < MAX_RESULTS_PER_CALL;
                      if (inFailedRequest) failedRows.add(origin.originalIndex);
                      return {
                          index: origin.originalIndex,
                          testCaseKey: origin.testCaseKey,
                          outcome: inFailedRequest ? 'failed' : 'not_sent',
                          code: failedAt?.reason,
                          message: inFailedRequest
                              ? `The request holding this result failed (${failedAt?.message ?? ''}). It may or may not have been recorded: send the run again; recorded results report as duplicates.`
                              : 'Not sent because an earlier request failed. Send the run again; recorded results report as duplicates.',
                      };
                  });
        const notSentAfterFailure = afterFailure.filter((item) => item.outcome === 'not_sent');

        const items = [...rejectedLocally, ...fromQcLink, ...afterFailure].sort((a, b) => a.index - b.index);
        const tally: Record<string, number> = {};
        for (const item of items) tally[item.outcome] = (tally[item.outcome] ?? 0) + 1;

        // The cycle's own totals after the write, so the user sees the effect and not only the receipt.
        const cycle = await client.get(cyclePath);
        const totals = cycle.ok ? cycleTotals(unwrap(cycle.data)) : undefined;

        // `conflict` (a clientResultId reused with a different status) is a problem, not a success.
        const problems = items.filter((item) => !['recorded', 'updated', 'duplicate'].includes(item.outcome)).length;
        return JSON.stringify(
            {
                sent: body.length - afterFailure.length,
                notSent: rejectedLocally.length + notSentAfterFailure.length,
                ...(failedRows.size > 0 ? { failed: failedRows.size } : {}),
                ...(failedAt !== undefined ? { requests: Math.ceil(failedAt.chunkStart / MAX_RESULTS_PER_CALL) + 1, stoppedBecause: `${failedAt.reason}: ${failedAt.message}` } : {}),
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
