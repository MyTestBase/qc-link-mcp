import { z } from 'zod';
import { describeFeature } from '../client/version.js';
import { toTestCaseDetail, unwrap } from '../mappers/entities.js';
import { unsupported } from './helpers.js';
import { expandSent, hasReferences, loadGroups, namesById, resolveReferences, type ExpandedStep, type GroupSummary, type ReferenceMark, type SentStep } from './sharedStepSupport.js';
import { SOURCE_PREFIX, sourceRepo, diffCase, ensureFolderPath, findBySource, loadFolderIndex, sourceLabel } from './caseSupport.js';
import { loadFieldDefinitions } from './caseReads.js';
import { customPropertiesSchema, diffCustomValues, mergeCustomValues, resolveCustomProperties } from './customFields.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { defineWriteTool, invalidArguments, refusal } from './types.js';
import { applyLinks, automationLinksField, planLinks, publicOutcome, registeredSlugs, statusWarnings, type LinkPlan, type LinkView } from './automationSupport.js';
import { provenanceFields, provenanceGiven, provenanceOf, provenanceWire, refuseProvenanceBelow } from './provenance.js';

export const PRIORITIES = ['highest', 'high', 'medium', 'low'] as const;
export const STATUSES = ['draft', 'ready', 'in_review', 'approved', 'deprecated'] as const;
export const AUTOMATION_STATUSES = ['not_automated', 'automated', 'partially_automated', 'manual_only', 'on_hold', 'blocked'] as const;

export { SOURCE_PREFIX };

const stepSchema = z.object({
    action: z.string().trim().min(1).max(2000),
    expectedResult: z.string().max(2000).optional(),
    testData: z.string().max(2000).optional(),
});

/**
 * A step is inline (`action`, with optional `testData` and `expectedResult`) **or** a reference
 * (`sharedStep`, a group's exact name or id) — feature 135 FR-5. Strict, so an invented key is refused, and the
 * two shapes are told apart here so the refusal names the step before any request is made (AC-5.3).
 */
const stepObject = z
    .object({
        action: z.string().trim().min(1).max(2000).optional(),
        expectedResult: z.string().max(2000).optional(),
        testData: z.string().max(2000).optional(),
        sharedStep: z.string().trim().min(1).max(255).optional(),
    })
    .strict();

/**
 * Checked on the array, not on each step: zod 4 gives a refinement no `path`, and the issue must name the step ("steps[1]").
 */
const stepsOrReferences = z
    .array(stepObject)
    .max(200)
    .superRefine((steps, ctx) => {
        steps.forEach((step, index) => {
            const at = `steps[${index}]`;
            const inline = step.action !== undefined || step.testData !== undefined || step.expectedResult !== undefined;
            if (step.sharedStep !== undefined && inline) {
                ctx.addIssue({ code: 'custom', path: [index], message: `${at}: give either action (an inline step) or sharedStep (a shared step group), not both` });
            } else if (step.sharedStep === undefined && step.action === undefined) {
                ctx.addIssue({ code: 'custom', path: [index], message: `${at}: give either action (an inline step) or sharedStep (a shared step group)` });
            }
        });
    });

const AUTOMATION_LINKS_SENTENCE =
    ' To link the case to the automated test that covers it, give automationLinks: [{repo, caseId}] (see link_automation for the rules); links are only added, a link that cannot be made is reported on the case, and automationStatus is never changed because of a link.';

const PROVENANCE_SENTENCE =
    ' On QC-Link API contract 2.25 or newer a case can also record where it came from: sourceDocumentPath, area, surface, declaredStatus, rationale and blockedBy (text; null clears one on update). get_test_case reads them back as sourceDocumentPath, sourceArea, sourceSurface, sourceDeclaredStatus, sourceRationale and sourceBlockedBy.';

const SHARED_STEP_SENTENCE =
    ' A step may instead be {sharedStep: "<group name or id>"} to use a shared step group (find names with get_shared_steps); the group\'s steps appear in that position and are changed by editing the group, not the case. Mixed with inline steps in any order.';

export const sourceIdSchema = z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, 'A source ID is letters, digits, dot, dash or underscore, such as TC-ACH-001.');

export const fields = {
    description: z.string().max(10000).optional(),
    preconditions: z.string().max(10000).optional(),
    expectedResult: z.string().max(10000).optional(),
    steps: z.array(stepSchema).max(200).optional().describe('In order. Each step is an action and what is expected.'),
    priority: z.enum(PRIORITIES).optional(),
    status: z.enum(STATUSES).optional().describe('New cases are created "ready" unless named. "deprecated" retires a case; nothing deletes one.'),
    labels: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    automationStatus: z.enum(AUTOMATION_STATUSES).optional().describe('Intent only; it never links or verifies automation.'),
    automationStatusReason: z.string().max(1000).optional(),
    customProperties: customPropertiesSchema,
};

/** Steps that may be references: `create_test_case`, `update_test_case` and (contract 2.25 or newer) `sync_test_cases`. */
export const caseFields = {
    ...fields,
    steps: stepsOrReferences
        .optional()
        .describe('In order. Each step is an action and what is expected, or {sharedStep: "<group name or id>"}.'),
};

/**
 * Feature 136 FR-6 — plan the call's links against the project's registered repositories before anything is written
 * (reads only), so a bad id or slug is known up front (AC-6.3). Read once per call (NFR-1).
 */
const planCallLinks = async (client: QcLinkWriteClient, projectId: string, wanted: readonly { repo: string; caseId: string }[] | undefined): Promise<LinkPlan | undefined> =>
    wanted === undefined ? undefined : planLinks(wanted, await registeredSlugs(client, projectId), client.supports('automationCaseIdShapes'));

/** The reply's `links` and `warnings` for a case after its links were ensured. Warns only (FR-7). */
const linksReply = async (
    client: QcLinkWriteClient,
    projectId: string,
    caseId: string,
    plan: LinkPlan,
    status: unknown,
    existing: readonly LinkView[] | undefined
): Promise<Record<string, unknown>> => {
    const done = await applyLinks(client, projectId, caseId, plan, existing);
    return { links: done.outcomes.map(publicOutcome), warnings: statusWarnings(typeof status === 'string' ? status : undefined, done.links) };
};

const caseView = (raw: Record<string, unknown>): Record<string, unknown> => {
    const detail = toTestCaseDetail(raw);
    return { id: detail.id, key: detail.key, title: detail.title, status: detail.status, priority: detail.priority };
};

export const createTestCase = defineWriteTool({
    name: 'create_test_case',
    description:
        'CHANGES QC-LINK: add a test case to a project, with its steps, in a folder path such as ["Property Owner","Leases","Renewal"] (missing folders are created, existing ones are never renamed or moved). Give sourceId (such as TC-ACH-001 from example-functional-cases) so asking again for the same case creates nothing and returns the one that exists. New cases are "ready". To change an existing case use update_test_case. Nothing here deletes.' + SHARED_STEP_SENTENCE + AUTOMATION_LINKS_SENTENCE + PROVENANCE_SENTENCE,
    schema: z.object({
        projectId: z.string().min(1),
        title: z.string().trim().min(1).max(500),
        sourceId: sourceIdSchema.optional().describe('The ID in the source repository, e.g. TC-ACH-001. Stored as a label so the case is added only once.'),
        folderPath: z.array(z.string().trim().min(1).max(100)).min(1).max(6).optional().describe('Folder names from the top: persona, module, feature.'),
        folderId: z.string().min(1).optional().describe('An existing folder, instead of folderPath.'),
        ...caseFields,
        automationLinks: automationLinksField,
        ...provenanceFields,
    }),
    run: async (client, args) => {
        if (args.folderPath !== undefined && args.folderId !== undefined) {
            return invalidArguments('Give folderPath or folderId, not both.');
        }
        const tooOld = refuseProvenanceBelow(client, provenanceGiven(args));
        if (tooOld !== undefined) return tooOld;
        const linkPlan = await planCallLinks(client, args.projectId, args.automationLinks);

        if (args.sourceId !== undefined) {
            const existing = await findBySource(client, args.projectId, args.sourceId);
            if (!existing.ok) return existing.output;
            if (existing.found) {
                // 136 AC-6.6: the links are still ensured, once, on the case that exists.
                const onExisting = linkPlan !== undefined && typeof existing.found.id === 'string' ? await linksReply(client, args.projectId, existing.found.id, linkPlan, existing.found.automationStatus ?? args.automationStatus, undefined) : {};
                return JSON.stringify(
                    {
                        created: false,
                        alreadyExists: true,
                        case: caseView(existing.found),
                        next: 'A case with this sourceId already exists, so nothing was created. Use update_test_case to change it.',
                        ...onExisting,
                    },
                    null,
                    2
                );
            }
        }

        // Shared step references (135 FR-5): resolved against one group list, before anything is created.
        let steps: readonly SentStep[] | undefined;
        let references: ReferenceMark[] = [];
        if (args.steps !== undefined) {
            if (hasReferences(args.steps)) {
                const library = await loadGroups(client, args.projectId);
                if (!library.ok) return library.output;
                const resolved = resolveReferences(args.steps, library.library.all);
                if (!resolved.ok) return resolved.output;
                steps = resolved.sent;
                references = resolved.references;
            } else {
                const resolved = resolveReferences(args.steps, []);
                if (!resolved.ok) return resolved.output;
                steps = resolved.sent;
            }
        }

        // Checked before anything is created, so a bad value leaves no folder behind (131 AC-5.5).
        let customProperties: Record<string, unknown> | undefined;
        if (args.customProperties !== undefined) {
            const defs = await loadFieldDefinitions(client, args.projectId);
            if (!defs.ok) return defs.output;
            const resolved = resolveCustomProperties(defs.byKey, args.customProperties, { creating: true });
            if (!resolved.ok) return invalidArguments(`Custom fields not accepted: ${resolved.errors.join(' ')} Nothing was created.`);
            customProperties = resolved.values;
        }

        let folderId = args.folderId;
        let foldersCreated: string[] = [];
        if (args.folderPath !== undefined) {
            const ensured = await ensureFolderPath(client, args.projectId, args.folderPath);
            if (!ensured.ok) return ensured.output;
            folderId = ensured.folderId;
            foldersCreated = ensured.created;
        }

        const labels = [...new Set([...(args.labels ?? []), ...(args.sourceId !== undefined ? [sourceLabel(args.sourceId)] : [])])];
        // Contract 2.24: the source ID is a real field, written beside the label (134 FR-5, D-1).
        const repo = args.sourceId !== undefined && client.supports('caseSourceId') ? sourceRepo() : undefined;
        const made = await client.post(`/projects/${args.projectId}/test-cases`, {
            ...(repo !== undefined && args.sourceId !== undefined ? { sourceRepo: repo, sourceId: args.sourceId } : {}),
            title: args.title,
            status: args.status ?? 'ready',
            ...(args.description !== undefined ? { description: args.description } : {}),
            ...(args.preconditions !== undefined ? { preconditions: args.preconditions } : {}),
            ...(args.expectedResult !== undefined ? { expectedResult: args.expectedResult } : {}),
            ...(steps !== undefined ? { steps } : {}),
            ...(args.priority !== undefined ? { priority: args.priority } : {}),
            ...(labels.length > 0 ? { labels } : {}),
            ...(args.automationStatus !== undefined ? { automationStatus: args.automationStatus } : {}),
            ...(args.automationStatusReason !== undefined ? { automationStatusReason: args.automationStatusReason } : {}),
            ...(folderId !== undefined ? { folderId } : {}),
            ...(customProperties !== undefined ? { customProperties } : {}),
            ...provenanceWire(args, true),
        });
        if (!made.ok && made.failure.code === 'SOURCE_ID_EXISTS') {
            // Another case took the source ID between the check above and the write: reported, not retried (AC-5.3).
            return JSON.stringify(
                {
                    created: false,
                    alreadyExists: true,
                    sourceId: args.sourceId,
                    sourceRepo: repo,
                    next: `A case with sourceId ${args.sourceId ?? ''} already exists in ${repo ?? 'this repository'}, so nothing was created. Use update_test_case to change it.`,
                },
                null,
                2
            );
        }
        if (!made.ok) {
            const note = foldersCreated.length > 0 ? ` Folders created before this failure: ${foldersCreated.join(' › ')}.` : '';
            return refusal({ ...made.failure, message: `${made.failure.message}${note}` });
        }

        const createdRow = (unwrap<unknown>(made.data) ?? {}) as Record<string, unknown>;
        // 136 FR-6: the case is written first; a link problem is reported on the case and never fails it (T-4).
        const linked = linkPlan !== undefined && typeof createdRow.id === 'string' ? await linksReply(client, args.projectId, createdRow.id, linkPlan, createdRow.automationStatus ?? args.automationStatus, []) : {};
        return JSON.stringify(
            {
                created: true,
                case: caseView(createdRow),
                ...(repo !== undefined ? { sourceRepo: repo } : {}),
                ...(references.length > 0 ? { sharedSteps: references } : {}),
                foldersCreated,
                ...linked,
            },
            null,
            2
        );
    },
});

export const updateTestCase = defineWriteTool({
    name: 'update_test_case',
    description:
        'CHANGES QC-LINK: change named fields of an existing test case, found by key (ECOM-142), id, or sourceId (TC-ACH-001); give exactly one. Only the fields you pass are touched, and naming values the case already holds changes nothing. Steps replace the whole step list. customProperties sets custom-field values by field name (see list_custom_fields); values you do not name are kept. folderPath or folderId moves the case to another folder (missing folders along a path are created; no folder is renamed or moved). Setting status "deprecated" retires a case; nothing deletes one. To add a new case use create_test_case.' + SHARED_STEP_SENTENCE + AUTOMATION_LINKS_SENTENCE + PROVENANCE_SENTENCE,
    schema: z.object({
        projectId: z.string().min(1),
        testCaseId: z.string().min(1).optional(),
        key: z.string().trim().min(1).max(100).optional(),
        sourceId: sourceIdSchema.optional(),
        title: z.string().trim().min(1).max(500).optional(),
        folderPath: z.array(z.string().trim().min(1).max(100)).min(1).max(6).optional().describe('Move the case to this folder, as names from the top (missing folders are created; existing ones are never renamed or moved).'),
        folderId: z.string().min(1).optional().describe('Move the case to this existing folder, instead of folderPath.'),
        ...caseFields,
        automationLinks: automationLinksField,
        ...provenanceFields,
    }),
    run: async (client, args) => {
        if (args.folderPath !== undefined && args.folderId !== undefined) {
            return invalidArguments('Give folderPath or folderId, not both.');
        }
        const provenance = provenanceGiven(args);
        const tooOld = refuseProvenanceBelow(client, provenance);
        if (tooOld !== undefined) return tooOld;
        const selectors = [args.testCaseId, args.key, args.sourceId].filter((v) => v !== undefined).length;
        if (selectors !== 1) return invalidArguments('Give exactly one of testCaseId, key or sourceId to say which case.');

        const wanted = {
            title: args.title,
            description: args.description,
            preconditions: args.preconditions,
            expectedResult: args.expectedResult,
            priority: args.priority,
            status: args.status,
            automationStatus: args.automationStatus,
            automationStatusReason: args.automationStatusReason,
        };
        const named = Object.entries(wanted).filter(([, v]) => v !== undefined);
        const moving = args.folderPath !== undefined || args.folderId !== undefined;
        if (named.length === 0 && args.steps === undefined && args.labels === undefined && args.customProperties === undefined && args.automationLinks === undefined && !moving && provenance.length === 0) {
            return invalidArguments('Name at least one field to change.');
        }

        // Resolve the case, then read it in full: the comparison needs what it holds now.
        let caseId = args.testCaseId;
        if (args.key !== undefined) {
            if (!client.supports('testCaseByKey')) {
                return unsupported(`This QC-Link cannot read a test case by its key (${describeFeature('testCaseByKey')}). Use testCaseId.`);
            }
        }
        if (args.sourceId !== undefined) {
            const located = await findBySource(client, args.projectId, args.sourceId);
            if (!located.ok) return located.output;
            if (!located.found || typeof located.found.id !== 'string') {
                return refusal({ kind: 'not_found', message: `No case in this project carries source ID ${args.sourceId}. Create it with create_test_case.` });
            }
            caseId = located.found.id;
        }
        const current = await client.get(
            args.key !== undefined
                ? `/projects/${args.projectId}/test-cases/by-key/${encodeURIComponent(args.key)}`
                : `/projects/${args.projectId}/test-cases/${caseId as string}`
        );
        if (!current.ok) return refusal(current.failure);
        const raw = (unwrap<unknown>(current.data) ?? {}) as Record<string, unknown>;
        if (typeof raw.id !== 'string') return invalidArguments('QC-Link did not return the case.');
        const detail = toTestCaseDetail(raw);

        // Steps (135 FR-5): references are resolved against one group list and expanded locally, so a repeat is
        // 'unchanged' and the diff can tell a reference from copies of its steps.
        let sentSteps: readonly SentStep[] | undefined;
        let wantedSteps: readonly (ExpandedStep | SentStep)[] | undefined;
        let references: ReferenceMark[] = [];
        let library: readonly GroupSummary[] | undefined;
        if (args.steps !== undefined) {
            if (hasReferences(args.steps)) {
                const listed = await loadGroups(client, args.projectId);
                if (!listed.ok) return listed.output;
                library = listed.library.all;
            }
            const resolved = resolveReferences(args.steps, library ?? []);
            if (!resolved.ok) return resolved.output;
            sentSteps = resolved.sent;
            references = resolved.references;
            if (references.length > 0) {
                const expanded = await expandSent(client, args.projectId, resolved.sent);
                if (!expanded.ok) return expanded.output;
                wantedSteps = expanded.steps;
            } else {
                wantedSteps = resolved.sent;
            }
        }

        const changes = diffCase(raw, { ...wanted, steps: wantedSteps as readonly ExpandedStep[] | undefined, labels: args.labels });
        let stepsNote: string | undefined;
        if (changes.steps !== undefined && sentSteps !== undefined) {
            changes.steps = sentSteps;
            const haveIds = [...new Set((detail.steps as Array<{ sharedStep?: { id?: string } }>).flatMap((s) => (s.sharedStep?.id !== undefined ? [s.sharedStep.id] : [])))];
            const wantIds = new Set(references.map((r) => r.id));
            const replaced = haveIds.filter((id) => !wantIds.has(id));
            if (replaced.length > 0) {
                if (library === undefined) {
                    const listed = await loadGroups(client, args.projectId);
                    if (listed.ok) library = listed.library.all;
                }
                const names = library === undefined ? undefined : namesById(library);
                const label = replaced.map((id) => names?.get(id) ?? id).join(', ');
                stepsNote = `${replaced.length} shared step reference(s) (${label}) were replaced ${references.length === 0 ? 'by copies' : 'in this list'}.`;
            } else if (references.length > 0 && haveIds.length === 0) {
                stepsNote = `copies were replaced by a reference to ${[...new Set(references.map((r) => `"${r.name}"`))].join(', ')}.`;
            }
        }

        // Contract 2.25: provenance values that differ from the stored ones; the same values are not a change (AC-8.2).
        if (provenance.length > 0) {
            const stored = provenanceOf(raw);
            for (const [wire, value] of Object.entries(provenanceWire(args))) {
                if (value !== (stored[wire] ?? null)) changes[wire] = value;
            }
        }

        // Contract 2.24: a case named by its source ID that does not hold the pair yet is given it (134 FR-5, FR-7).
        const repo = args.sourceId !== undefined && client.supports('caseSourceId') ? sourceRepo() : undefined;
        if (repo !== undefined && args.sourceId !== undefined && (typeof raw.sourceId !== 'string' || raw.sourceId === '')) {
            changes.sourceRepo = repo;
            changes.sourceId = args.sourceId;
        }

        // Custom values (131 FR-5): checked against the project's fields, then merged into what the case
        // holds — QC-Link replaces the whole object on update.
        if (args.customProperties !== undefined) {
            const defs = await loadFieldDefinitions(client, args.projectId);
            if (!defs.ok) return defs.output;
            const resolved = resolveCustomProperties(defs.byKey, args.customProperties, { creating: false });
            if (!resolved.ok) return invalidArguments(`Custom fields not accepted: ${resolved.errors.join(' ')} Nothing was changed.`);
            if (client.supports('caseCustomPropertiesPatch')) {
                // Contract 2.23: QC-Link merges by name; send only what differs, never `customProperties` beside it (FR-2).
                const patch = diffCustomValues(raw.customProperties, resolved.values);
                if (Object.keys(patch).length > 0) changes.customPropertiesPatch = patch;
            } else {
                const { merged, changed } = mergeCustomValues(raw.customProperties, resolved.values);
                if (changed) changes.customProperties = merged;
            }
        }

        // Moving (131 FR-4): compare with where the case is before creating anything, so naming the folder
        // it is already in creates no folder and no version.
        let move: { from: string[] | null; to: string[] | null } | undefined;
        let foldersCreated: string[] = [];
        if (moving) {
            const tree = await loadFolderIndex(client, args.projectId);
            if (!tree.ok) return tree.output;
            const currentFolderId = typeof raw.folderId === 'string' ? raw.folderId : undefined;
            const from = tree.index.pathOf(currentFolderId) ?? null;
            if (args.folderId !== undefined) {
                const to = tree.index.pathOf(args.folderId);
                if (to === undefined) return invalidArguments(`Folder ${args.folderId} is not a folder of this project.`);
                if (args.folderId !== currentFolderId) {
                    changes.folderId = args.folderId;
                    move = { from, to };
                }
            } else if (args.folderPath !== undefined) {
                const same = from !== null && from.length === args.folderPath.length && from.every((n, i) => n.toLowerCase() === (args.folderPath as string[])[i]?.toLowerCase());
                if (!same) {
                    const ensured = await ensureFolderPath(client, args.projectId, args.folderPath);
                    if (!ensured.ok) return ensured.output;
                    foldersCreated = ensured.created;
                    if (ensured.folderId !== currentFolderId) {
                        changes.folderId = ensured.folderId;
                        move = { from, to: args.folderPath };
                    }
                }
            }
        }

        const key = detail.key;
        const linkPlan = await planCallLinks(client, args.projectId, args.automationLinks);
        if (Object.keys(changes).length === 0) {
            const onlyLinks = linkPlan !== undefined ? await linksReply(client, args.projectId, String(raw.id), linkPlan, raw.automationStatus, undefined) : {};
            return JSON.stringify({ updated: false, changed: [], case: caseView(raw), note: linkPlan !== undefined ? 'The case already holds these values; nothing about the case was changed and no version was created. The links are reported below.' : 'The case already holds these values; nothing was changed and no version was created.', ...onlyLinks }, null, 2);
        }

        const version = typeof raw.currentVersionNumber === 'number' ? raw.currentVersionNumber : undefined;
        const put = await client.put(`/projects/${args.projectId}/test-cases/${raw.id}`, {
            ...changes,
            // A save of what was read: a concurrent edit is refused as a conflict, not overwritten.
            ...(version !== undefined ? { expectedVersionNumber: version } : {}),
        });
        if (!put.ok) {
            const note = foldersCreated.length > 0 ? ` Folders created before this failure: ${foldersCreated.join(' › ')}.` : '';
            return refusal({ ...put.failure, message: `${put.failure.message}${note}` });
        }

        const after = (unwrap<unknown>(put.data) ?? {}) as Record<string, unknown>;
        // 136 FR-6: the case is written first; links are only ever added, and a link problem never undoes the update (T-4, AC-6.4).
        const linkedAfter = linkPlan !== undefined ? await linksReply(client, args.projectId, String(raw.id), linkPlan, after.automationStatus ?? raw.automationStatus ?? args.automationStatus, undefined) : {};
        return JSON.stringify(
            {
                updated: true,
                changed: Object.keys(changes).map((name) => (name === 'customPropertiesPatch' ? 'customProperties' : name)),
                ...(move !== undefined ? { moved: move, foldersCreated } : {}),
                ...(changes.sourceId !== undefined ? { sourceRepo: repo } : {}),
                ...(changes.steps !== undefined && references.length > 0 ? { sharedSteps: references } : {}),
                ...(stepsNote !== undefined ? { stepsNote } : {}),
                case: caseView({ ...raw, ...after }),
                version: typeof after.currentVersionNumber === 'number' ? after.currentVersionNumber : undefined,
                key,
                ...linkedAfter,
            },
            null,
            2
        );
    },
});
