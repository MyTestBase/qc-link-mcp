import { z } from 'zod';
import { unwrap } from '../mappers/entities.js';
import { normaliseSteps } from './caseSupport.js';
import {
    GROUP_NAME_MAX,
    USAGE_PREVIEW,
    groupPath,
    groupsPath,
    isUuid,
    loadGroups,
    notFoundText,
    readGroup,
    readUsage,
    toGroupSummary,
    type GroupDetail,
} from './sharedStepSupport.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';

/**
 * The shared step group write tools — feature 135, FR-2 / FR-3 / FR-4 / NFR-3 / NFR-4.
 *
 * Three small tools, not one with an action argument (spec TD-3): a model that wants to delete must say
 * so by name. Roles are QC-Link's (Tester writes, Project Admin deletes); a refusal is shown as received
 * and never retried. `delete_shared_step` is **the one deletion this server has** (owner D-2, 2026-11-05):
 * one group, exact-name confirmation, refused by QC-Link while any case uses it, and the write client's
 * `delete` accepts no other path.
 */

const groupStepSchema = z
    .object({
        action: z.string().trim().min(1).max(2000),
        testData: z.string().max(2000).optional(),
        expectedResult: z.string().max(2000).optional(),
    })
    .strict();

const stepsSchema = z.array(groupStepSchema).min(1).max(200);

type WantedGroupStep = z.infer<typeof groupStepSchema>;

const view = (group: GroupDetail, withSteps: boolean): Record<string, unknown> => ({
    id: group.id,
    name: group.name,
    description: group.description,
    stepCount: group.steps.length,
    usageCount: group.usageCount,
    ...(withSteps ? { steps: group.steps.map((s, i) => ({ position: i + 1, action: s.action, testData: s.testData, expectedResult: s.expectedResult })) } : {}),
});

const sameSteps = (have: GroupDetail['steps'], wanted: readonly WantedGroupStep[]): boolean => normaliseSteps(have) === normaliseSteps(wanted);

const sameText = (a: string | null | undefined, b: string | null | undefined): boolean => (a ?? '') === (b ?? '');

const body = (name: string, description: string | undefined, steps: readonly WantedGroupStep[]): Record<string, unknown> => ({
    name,
    ...(description !== undefined ? { description } : {}),
    steps: steps.map((s) => ({
        action: s.action,
        ...(s.testData !== undefined ? { testData: s.testData } : {}),
        ...(s.expectedResult !== undefined ? { expectedResult: s.expectedResult } : {}),
    })),
});

const json = (value: unknown): string => JSON.stringify(value, null, 2);

export const createSharedStep = defineWriteTool({
    name: 'create_shared_step',
    description:
        'CHANGES QC-LINK: create a shared step group in a project — a named, reusable block of steps (name, optional description, at least one step with an action) that test cases can then reference by name in create_test_case, update_test_case or sync_test_cases instead of copying the steps. Names are unique per project: if the name is taken the call changes nothing and tells you which group holds it. Sending the same group twice creates one. Needs the Tester role in the project; a Viewer is refused by QC-Link. Nothing here deletes.',
    schema: z.object({
        projectId: z.string().min(1),
        name: z.string().trim().min(1).max(GROUP_NAME_MAX),
        description: z.string().max(10000).optional(),
        steps: stepsSchema.describe('In order; at least one. Each step has an action, and optionally test data and an expected result.'),
    }),
    run: async (client, args) => {
        const name = args.name.trim();
        const listed = await loadGroups(client, args.projectId);
        if (!listed.ok) return listed.output;
        const taken = listed.library.all.find((g) => g.name === name);
        if (taken !== undefined) {
            const existing = await readGroup(client, args.projectId, taken.id);
            if (!existing.ok) return existing.output;
            const identical = sameText(existing.group.description, args.description) && sameSteps(existing.group.steps, args.steps);
            if (identical) {
                return json({ created: false, alreadyExists: true, identical: true, group: view(existing.group, true) });
            }
            return json({
                created: false,
                alreadyExists: true,
                group: { id: taken.id, name: taken.name, stepCount: taken.stepCount, usageCount: taken.usageCount },
                next: `A group named "${name}" already exists (id ${taken.id}), so nothing was created. Use update_shared_step to change it.`,
            });
        }

        const made = await client.post(groupsPath(args.projectId), body(name, args.description, args.steps));
        if (!made.ok) {
            // A duplicate that slipped in between the check and the write is an unhandled 500 in QC-Link: shown as received.
            const hint = made.failure.kind === 'server_error' ? ' Read the group list with get_shared_steps before repeating: the group may already exist.' : '';
            return refusal({ ...made.failure, message: `${made.failure.message}${hint}` });
        }
        const raw = (unwrap<unknown>(made.data) ?? {}) as Record<string, unknown>;
        const summary = toGroupSummary(raw);
        if (summary === undefined) return invalidArguments('QC-Link did not return the new shared step group; read the group list before repeating.');
        const read = await readGroup(client, args.projectId, summary.id);
        return json({ created: true, group: read.ok ? view(read.group, true) : { id: summary.id, name: summary.name, stepCount: args.steps.length } });
    },
});

export const updateSharedStep = defineWriteTool({
    name: 'update_shared_step',
    description:
        'CHANGES QC-LINK: change a shared step group\'s name, description and steps, found by id or exact name. The steps you send REPLACE the group\'s whole step list; leave steps out to keep them (a rename or a new description). Every test case that uses the group changes with it, so if any case uses the group nothing is written until you repeat the call with confirmUsage set to the number of cases using it; the refusal lists the first ten. Sending what the group already holds changes nothing. Needs the Tester role. Nothing here deletes.',
    schema: z.object({
        projectId: z.string().min(1),
        id: z.string().trim().min(1).max(100).optional().describe('The group id. Give exactly one of id or name.'),
        name: z.string().trim().min(1).max(GROUP_NAME_MAX).optional().describe("The group's current exact name."),
        newName: z.string().trim().min(1).max(GROUP_NAME_MAX).optional().describe('A new name; omit to keep the name.'),
        description: z.string().max(10000).optional().describe('A new description; an empty string clears it; omit to keep it.'),
        steps: stepsSchema.optional().describe("The group's whole step list after the change, in order. Omit it to keep the steps as they are (a rename or a new description)."),
        confirmUsage: z.number().int().min(0).optional().describe('Required when any case uses the group: the exact number of cases using it.'),
    }),
    run: async (client, args) => {
        if ([args.id, args.name].filter((v) => v !== undefined).length !== 1) return invalidArguments('Give exactly one of id or name to say which group.');
        if (args.id !== undefined && !isUuid(args.id)) return invalidArguments(`id must be a shared step group id (a UUID); "${args.id.slice(0, 60)}" is not.`);
        if (args.newName === undefined && args.description === undefined && args.steps === undefined) {
            return invalidArguments('Give at least one of newName, description or steps: there is nothing to change.');
        }

        const listed = await loadGroups(client, args.projectId);
        if (!listed.ok) return listed.output;
        const all = listed.library.all;
        const target = args.id !== undefined ? all.find((g) => g.id.toLowerCase() === (args.id as string).toLowerCase()) : all.find((g) => g.name === args.name);
        if (target === undefined) {
            return refusal({ kind: 'not_found', message: notFoundText((args.id ?? args.name) as string, all, args.id !== undefined) });
        }
        const read = await readGroup(client, args.projectId, target.id);
        if (!read.ok) return read.output;
        const current = read.group;

        const nextName = args.newName ?? current.name;
        const nextDescription = args.description !== undefined ? args.description : (current.description ?? undefined);
        // QC-Link replaces the whole list on every write, so when the caller sent no steps the group's own are sent back.
        const keptSteps: WantedGroupStep[] = current.steps.map((st) => ({
            action: st.action,
            ...(st.testData ? { testData: st.testData } : {}),
            ...(st.expectedResult ? { expectedResult: st.expectedResult } : {}),
        }));
        const nextSteps = args.steps ?? keptSteps;
        const unchanged = nextName === current.name && sameText(nextDescription, current.description) && sameSteps(current.steps, nextSteps);
        if (unchanged) {
            return json({ updated: false, unchanged: true, group: view(current, true), note: 'The group already holds exactly this; nothing was changed.' });
        }
        if (nextName !== current.name) {
            const clash = all.find((g) => g.name === nextName && g.id !== current.id);
            if (clash !== undefined) {
                return json({
                    updated: false,
                    alreadyExists: true,
                    group: { id: clash.id, name: clash.name },
                    next: `Another group is already named "${nextName}" (id ${clash.id}), so nothing was changed. Choose a different newName.`,
                });
            }
        }

        // Every case using the group changes with it: the count is read now, and must be the one the caller confirmed.
        const used = await readUsage(client, args.projectId, current.id, 1, USAGE_PREVIEW);
        if (!used.ok) return used.output;
        const affected = used.usage.count;
        if (affected >= 1 && args.confirmUsage !== affected) {
            return json({
                updated: false,
                needsConfirmation: true,
                usageCount: affected,
                cases: used.usage.cases.map((c) => ({ key: c.key, title: c.title })),
                next: `${affected} case${affected === 1 ? '' : 's'} use this group. Nothing was written. Repeat with confirmUsage: ${affected} to apply.`,
            });
        }

        const put = await client.put(groupPath(args.projectId, current.id), body(nextName, nextDescription, nextSteps));
        if (!put.ok) return refusal(put.failure);
        const after = await readGroup(client, args.projectId, current.id);
        return json({
            updated: true,
            group: after.ok ? view(after.group, true) : { id: current.id, name: nextName, stepCount: nextSteps.length },
            stepsBefore: current.steps.length,
            stepsAfter: after.ok ? after.group.steps.length : nextSteps.length,
            replacedWholeList: args.steps !== undefined,
            casesAffected: affected,
        });
    },
});

export const deleteSharedStep = defineWriteTool({
    name: 'delete_shared_step',
    description:
        "CHANGES QC-LINK: delete ONE shared step group, found by id, only when no test case uses it. confirmName must equal the group's exact name, character for character; without it nothing is deleted and you are told the name and how many cases use the group. QC-Link refuses to delete a group that any case still uses; list those with get_shared_steps usage. One group per call; there is no bulk form. Needs the Project Admin role; a Tester is refused by QC-Link. The group's name can be reused afterwards. Apart from unlink_automation (which removes one automation link), this is the only tool here that deletes anything.",
    schema: z.object({
        projectId: z.string().min(1),
        id: z.string().min(1).max(100).describe('One shared step group id. A list is not accepted.'),
        confirmName: z.string().min(1).max(GROUP_NAME_MAX).describe("The group's exact name, character for character."),
    }),
    run: async (client, args) => {
        if (!isUuid(args.id)) return invalidArguments(`id must be one shared step group id (a UUID); "${args.id.slice(0, 60)}" is not. One group is deleted per call.`);

        const read = await readGroup(client, args.projectId, args.id);
        if (!read.ok) return read.output;
        const group = read.group;
        if (args.confirmName !== group.name) {
            return json({
                deleted: false,
                name: group.name,
                usageCount: group.usageCount,
                next: 'Nothing was deleted. Repeat with confirmName set to the exact name to delete.',
            });
        }

        const gone = await client.delete(groupPath(args.projectId, group.id));
        if (!gone.ok) {
            if (gone.failure.code === 'SHARED_STEP_IN_USE') {
                return refusal({
                    ...gone.failure,
                    message: `${gone.failure.message} ${group.usageCount} case${group.usageCount === 1 ? '' : 's'} use it; read them with get_shared_steps (id, usage: true).`,
                });
            }
            return refusal(gone.failure);
        }
        return json({ deleted: true, name: group.name, nameReusable: true });
    },
});
