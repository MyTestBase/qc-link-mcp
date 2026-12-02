import { z } from 'zod';
import { describeFeature } from '../client/version.js';
import { toCycleSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { unsupported } from './helpers.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';

/** A selection bigger than this is previewed before anything is created (128 FR-2 AC-2.4). */
export const CONFIRM_ABOVE = 50;
/** More than this in one folder is refused: a cycle that size is a decision, not a default. */
export const FOLDER_SELECTION_CAP = 2000;
const KEY_LOOKUP_BATCH = 5;
const DEFAULT_CYCLE_DAYS = 14;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a calendar date such as 2026-11-30.');

interface CaseRef {
    readonly id: string;
    readonly key: string | undefined;
    readonly status: string | undefined;
}

const toCaseRef = (raw: unknown): CaseRef | undefined => {
    const record = (unwrap<unknown>(raw) ?? {}) as Record<string, unknown>;
    return typeof record.id === 'string'
        ? {
              id: record.id,
              key: typeof record.key === 'string' ? record.key : undefined,
              status: typeof record.status === 'string' ? record.status : undefined,
          }
        : undefined;
};

const addDays = (isoDay: string, days: number): string => {
    const date = new Date(`${isoDay}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};

export const createTestCycle = defineWriteTool({
    name: 'create_test_cycle',
    description:
        'CHANGES QC-LINK: create a test cycle in a project from case keys (such as ECOM-142), a folder, or both. A selection from a folder, or of more than 50 cases, is only previewed until you repeat the call with confirmCaseCount set to the count shown. Keys that match no case are reported. Use when the user asks to start a round of testing; to record results use record_test_results. Dates default to today and 14 days later.',
    schema: z.object({
        projectId: z.string().min(1),
        name: z.string().trim().min(1).max(200),
        description: z.string().max(2000).optional(),
        testCaseKeys: z.array(z.string().trim().min(1).max(100)).max(100).optional().describe('QC-Link case keys, up to 100.'),
        folderId: z.string().min(1).optional().describe('Include every live case in this folder and its sub-folders.'),
        startDate: isoDate.optional(),
        endDate: isoDate.optional(),
        confirmCaseCount: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe('Repeat the call with the case count the preview showed to create the cycle.'),
    }),
    run: async (client, args) => {
        const keys = [...new Set(args.testCaseKeys ?? [])];
        if (keys.length === 0 && args.folderId === undefined) {
            return invalidArguments('Give testCaseKeys, a folderId, or both: a cycle needs cases.');
        }
        const today = new Date().toISOString().slice(0, 10);
        const startDate = args.startDate ?? today;
        const endDate = args.endDate ?? addDays(startDate, DEFAULT_CYCLE_DAYS);
        if (endDate < startDate) return invalidArguments(`endDate ${endDate} is before startDate ${startDate}.`);

        const cases = new Map<string, CaseRef>();
        const notFound: string[] = [];

        if (keys.length > 0) {
            if (!client.supports('testCaseByKey')) {
                return unsupported(
                    `This QC-Link cannot look up test cases by key (${describeFeature('testCaseByKey')}). Pass a folderId instead.`
                );
            }
            for (let at = 0; at < keys.length; at += KEY_LOOKUP_BATCH) {
                const batch = keys.slice(at, at + KEY_LOOKUP_BATCH);
                const answers = await Promise.all(
                    batch.map((key) =>
                        client.get(`/projects/${args.projectId}/test-cases/by-key/${encodeURIComponent(key)}`)
                    )
                );
                for (const [index, answer] of answers.entries()) {
                    if (answer.ok) {
                        const ref = toCaseRef(answer.data);
                        if (ref) cases.set(ref.id, ref);
                        else notFound.push(batch[index] as string);
                    } else if (answer.failure.kind === 'not_found') {
                        notFound.push(batch[index] as string);
                    } else {
                        // Anything but "no such case" is a refusal the caller must see; nothing was created.
                        return refusal(answer.failure);
                    }
                }
            }
        }

        if (args.folderId !== undefined) {
            for (let page = 1; ; page++) {
                const answer = await client.get(`/projects/${args.projectId}/test-cases`, {
                    folderId: args.folderId,
                    limit: 100,
                    page,
                    hideDeprecated: client.supports('testCaseHideDeprecated') ? 'true' : undefined,
                });
                if (!answer.ok) return refusal(answer.failure);
                const { items, total } = unwrapCollection(answer.data);
                if (total > FOLDER_SELECTION_CAP) {
                    return invalidArguments(
                        `That folder holds ${total} cases, more than the ${FOLDER_SELECTION_CAP} one cycle may be created from at once. Pick a narrower folder.`
                    );
                }
                for (const item of items) {
                    const ref = toCaseRef(item);
                    // Retired cases are not run; an older QC-Link ignores the filter, so it is applied here too.
                    if (ref && ref.status !== 'deprecated') cases.set(ref.id, ref);
                }
                if (items.length === 0 || page * 100 >= total) break;
            }
        }

        if (cases.size === 0) {
            return refusal({
                kind: 'no_match',
                message: `No test case matched${notFound.length > 0 ? ` (not found: ${notFound.join(', ')})` : ''}. No cycle was created.`,
            });
        }

        const mustConfirm = args.folderId !== undefined || cases.size > CONFIRM_ABOVE;
        if (mustConfirm && args.confirmCaseCount !== cases.size) {
            return JSON.stringify(
                {
                    created: false,
                    preview: true,
                    caseCount: cases.size,
                    notFound,
                    startDate,
                    endDate,
                    next: `Nothing was created. Repeat the call with confirmCaseCount: ${cases.size} to create "${args.name}" with these ${cases.size} cases.`,
                },
                null,
                2
            );
        }

        const created = await client.post(`/projects/${args.projectId}/test-cycles`, {
            name: args.name,
            ...(args.description !== undefined ? { description: args.description } : {}),
            startDate,
            endDate,
            testCaseIds: [...cases.keys()],
        });
        if (!created.ok) return refusal(created.failure);

        return JSON.stringify(
            {
                created: true,
                cycle: toCycleSummary(unwrap(created.data)),
                caseCount: cases.size,
                notFound,
                datesDefaulted: args.startDate === undefined || args.endDate === undefined,
            },
            null,
            2
        );
    },
});
