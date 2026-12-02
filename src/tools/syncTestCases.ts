import { z } from 'zod';
import { describeFeature, type ContractFeature } from '../client/version.js';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { coveredBy, resolveRequirementRefs } from './caseLinks.js';
import { loadFieldDefinitions } from './caseReads.js';
import {
    adoptRows,
    diffCase,
    ensureFolderPath,
    findBySource,
    isAdopted,
    labelsOf,
    loadFolderIndex,
    markAdopted,
    scanForAdoption,
    sourceIdOf,
    sourceLabel,
    sourceRepo,
    type AdoptionRow,
    type FolderIndex,
} from './caseSupport.js';
import { diffCustomValues, mergeCustomValues, resolveCustomProperties } from './customFields.js';
import { caseFields, fields, sourceIdSchema } from './testCaseWrites.js';
import { provenanceGiven, provenanceWire, syncProvenanceFields } from './provenance.js';
import { loadGroups, notFoundText, resolveGroupRef, type GroupSummary, type SentStep } from './sharedStepSupport.js';
import { applyLinks, automationLinksField, planLinks, publicOutcome, registeredSlugs, statusWarnings, type LinkPlan } from './automationSupport.js';
import { defineWriteTool, invalidArguments, refusal, type ToolOutput } from './types.js';
import { unsupported } from './helpers.js';
import type { FieldDefinition } from './caseReads.js';

/**
 * `sync_test_cases` — push up to 100 cases in one call, each created or updated by its source ID
 * (feature 131 FR-8). It is the corpus push `example-functional-cases` was missing: idempotent, so a
 * run that failed half-way is simply run again, and a second identical run writes nothing.
 *
 * Nothing is retried (128 TD-4). A refusal that would hit every remaining case — the token, the rate
 * limit — stops the batch; the cases not reached are reported, never silently dropped.
 */

/** Cases per call below contract 2.24 (feature 131). */
export const MAX_BATCH = 100;
/** Cases per call on contract 2.24 or newer: QC-Link's own cap on its sync call (feature 134 D-4). */
export const MAX_BATCH_SERVER = 200;
/** More writes than this are previewed and need a confirmation naming the count (131 TD-9). */
export const CONFIRM_WRITES_ABOVE = 50;
const CONCURRENCY = 4;
const SCAN_PAGE = 100;
const SCAN_PAGES_MAX = 100;

const caseInput = z.object({
    sourceId: sourceIdSchema,
    title: z.string().trim().min(1).max(500),
    ...fields,
    steps: caseFields.steps,
    ...syncProvenanceFields,
    automationLinks: automationLinksField,
    expectedVersionNumber: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe('The version this case had when you last read it (versionNumber from list_test_cases or a sync answer). If someone has saved it since, it is not written and is reported version_conflict. Leave it out to overwrite. Needs QC-Link API contract 2.25 or newer.'),
    folderPath: z.array(z.string().trim().min(1).max(100)).min(1).max(6).optional().describe('Folder names from the top: persona, module, feature.'),
    folderId: z.string().min(1).optional().describe('An existing folder, instead of folderPath.'),
    requirements: z.array(z.string().trim().min(1).max(100)).max(100).optional().describe('Requirement ids or keys (PROJ-R12) the case should cover. Added; never dropped.'),
});
type CaseInput = z.infer<typeof caseInput>;
/** A case with its steps settled: each is inline or `{sharedStepGroupId}` (shared step names resolved). */
type PreparedCase = Omit<CaseInput, 'steps'> & { steps?: SentStep[] | undefined };

type Row = Record<string, unknown>;
type Outcome = 'created' | 'updated' | 'unchanged' | 'failed' | 'not_attempted';

interface Plan {
    readonly input: PreparedCase;
    kind: 'create' | 'update' | 'unchanged' | 'failed';
    reason?: string;
    raw?: Row;
    changes: Record<string, unknown>;
    /** The folder the case must end up in, when it must be set. */
    folder?: { path?: readonly string[]; id?: string };
    linkIds: string[];
    unresolvedRequirements: string[];
}

interface Result {
    sourceId: string;
    outcome: Outcome;
    key?: string | undefined;
    changed?: string[];
    reason?: string;
    note?: string;
    requirementsNotFound?: string[];
    /** Contract 2.25 (135): present only when QC-Link reports it. */
    versionNumber?: number;
    changes?: Record<string, unknown>;
    storedVersionNumber?: number;
    updatedBy?: string | null;
    updatedAt?: string;
    notes?: string[];
}

/** Run `work` over `items`, `limit` at a time, keeping the order of the results. */
const pool = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
    const out: R[] = new Array<R>(items.length);
    let next = 0;
    const runner = async (): Promise<void> => {
        while (next < items.length) {
            const i = next++;
            out[i] = await work(items[i] as T);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
    return out;
};

/** Every case that carries a source label, grouped by source ID. */
const scanExisting = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; bySource: Map<string, Row[]>; complete: boolean } | { ok: false; output: ToolOutput }> => {
    const bySource = new Map<string, Row[]>();
    let seen = 0;
    for (let page = 1; page <= SCAN_PAGES_MAX; page++) {
        const answer = await client.get(`/projects/${projectId}/test-cases`, { labels: 'source:', page, limit: SCAN_PAGE });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        const { items, total } = unwrapCollection(answer.data);
        for (const item of items) {
            const row = (item ?? {}) as Row;
            if (row.isDeleted === true) continue;
            const id = sourceIdOf(labelsOf(row));
            if (id !== undefined) bySource.set(id, [...(bySource.get(id) ?? []), row]);
        }
        seen += items.length;
        if (items.length === 0 || seen >= total) return { ok: true, bySource, complete: true };
    }
    return { ok: true, bySource, complete: false };
};

/** Which cases use each contract 2.25 input; empty lists mean the input is not used. */
const phaseBInputs = (cases: readonly CaseInput[]): Array<{ feature: ContractFeature; input: string; sourceIds: string[] }> => {
    const used = (test: (c: CaseInput) => boolean): string[] => cases.filter(test).map((c) => c.sourceId);
    return [
        { feature: 'caseSyncSharedSteps' as const, input: 'sharedStep (a shared step reference in steps)', sourceIds: used((c) => c.steps?.some((step) => step.sharedStep !== undefined) === true) },
        { feature: 'caseProvenance' as const, input: 'provenance (sourceDocumentPath, area, surface, declaredStatus, rationale, blockedBy)', sourceIds: used((c) => provenanceGiven(c).length > 0) },
        { feature: 'caseSyncVersionGuard' as const, input: 'expectedVersionNumber', sourceIds: used((c) => c.expectedVersionNumber !== undefined) },
    ].filter((entry) => entry.sourceIds.length > 0);
};

/** Below 2.25 every Phase B input is refused by name, naming the contract and the cases; no request is sent (AC-12.1, AC-7.4, AC-8.4). */
const refuseOlderThan225 = (client: QcLinkClient, cases: readonly CaseInput[]): ToolOutput | undefined => {
    const refused = phaseBInputs(cases).filter((entry) => !client.supports(entry.feature));
    if (refused.length === 0) return undefined;
    const lines = refused.map((entry) => `${entry.input} on ${entry.sourceIds.slice(0, 5).join(', ')}${entry.sourceIds.length > 5 ? ` and ${entry.sourceIds.length - 5} more` : ''} (${describeFeature(entry.feature)})`);
    return unsupported(`This QC-Link cannot take ${lines.join('; ')}. Leave those inputs out. Nothing was sent.`);
};

/** A case's steps with each `{sharedStep}` resolved to `{sharedStepGroupId}`, or why one cannot be (that case fails; the others go on). */
const prepareSteps = (
    steps: CaseInput['steps'],
    library: readonly GroupSummary[]
): { ok: true; steps: SentStep[] | undefined } | { ok: false; reason: string } => {
    if (steps === undefined) return { ok: true, steps: undefined };
    const sent: SentStep[] = [];
    for (const [index, step] of steps.entries()) {
        if (step.sharedStep !== undefined) {
            const resolved = resolveGroupRef(library, step.sharedStep);
            if (!resolved.ok) return { ok: false, reason: `${notFoundText(step.sharedStep, library, false)} (steps[${index}]); this case was not sent` };
            sent.push({ sharedStepGroupId: resolved.group.id });
        } else if (step.action !== undefined) {
            sent.push({
                action: step.action,
                ...(step.testData !== undefined ? { testData: step.testData } : {}),
                ...(step.expectedResult !== undefined ? { expectedResult: step.expectedResult } : {}),
            });
        } else {
            return { ok: false, reason: `steps[${index}] has neither an action nor a sharedStep; this case was not sent` };
        }
    }
    return { ok: true, steps: sent };
};

const pathKey = (path: readonly string[]): string => path.map((n) => n.toLowerCase()).join('\u0001');

const describeRefusal = (output: ToolOutput): string => (typeof output === 'string' ? output : output.text.split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 300));

export const syncTestCases = defineWriteTool({
    name: 'sync_test_cases',
    description:
        `CHANGES QC-LINK: push up to ${MAX_BATCH_SERVER} test cases in one call (${MAX_BATCH} on a QC-Link older than API contract 2.24), each created or updated by its sourceId (such as TC-POA-LED-001 from example-functional-cases). A case with no match is created; a case that exists is changed in only the fields that differ; one that already matches is left alone and nothing is sent for it — so sending the same batch twice changes nothing. Each case may carry folderPath (missing folders are created once; no folder is renamed or moved), customProperties and requirements (added, never dropped). A batch that would write more than ${CONFIRM_WRITES_ABOVE} cases is only previewed; repeat the call with confirmWrites set to the count to apply it. The answer lists every case as created, updated, unchanged or failed with the reason; one failure does not stop the rest. On QC-Link API contract 2.25 or newer you can also send shared step references ({sharedStep: "<group name or id>"} steps, compared as references), provenance fields (sourceDocumentPath, area, surface, declaredStatus, rationale, blockedBy), and expectedVersionNumber per case so a case a person edited since you last read it is reported as version_conflict (not written, with the stored version and last editor) instead of overwritten; the preview shows each changed field's old and new value, and every created, updated or unchanged case reports its versionNumber (a case a dry run would create has none). Each case may also carry automationLinks [{repo, caseId}] to link it to the automated test that covers it: they are applied after the cases are written, only ever added, reported per case (a link that cannot be made never fails its case), and automationStatus is never changed because of a link. Nothing here deletes.`,
    schema: z.object({
        projectId: z.string().min(1),
        cases: z.array(caseInput).min(1).max(MAX_BATCH_SERVER),
        confirmWrites: z.number().int().min(0).optional().describe('The number of cases the preview said would be written.'),
    }),
    run: (client, args) => syncWithLinks(client, args),
});

type SyncArgs = { projectId: string; cases: CaseInput[]; confirmWrites?: number | undefined };

/** The sync itself — exactly what it was before feature 136: its cases carry no automation link (AC-6.7). */
const syncCases = async (client: QcLinkWriteClient, args: SyncArgs): Promise<ToolOutput> => {
        // Contract 2.25 inputs an older QC-Link would drop or misread are refused by name before any request (135 FR-12).
        const tooOld = refuseOlderThan225(client, args.cases);
        if (tooOld !== undefined) return tooOld;
        const bulk = client.supports('caseSync');
        if (!bulk && args.cases.length > MAX_BATCH) {
            return invalidArguments(`This QC-Link takes at most ${MAX_BATCH} cases per sync call (${describeFeature('caseSync')} for ${MAX_BATCH_SERVER}); ${args.cases.length} were given. Nothing was written.`);
        }
        const dupes = [...new Set(args.cases.map((c) => c.sourceId).filter((id, i, all) => all.indexOf(id) !== i))];
        if (dupes.length > 0) return invalidArguments(`These source IDs appear more than once in the batch: ${dupes.join(', ')}. Each case must have its own sourceId. Nothing was written.`);
        for (const c of args.cases) {
            if (c.folderPath !== undefined && c.folderId !== undefined) return invalidArguments(`${c.sourceId}: give folderPath or folderId, not both. Nothing was written.`);
        }
        // Shared step names are resolved against one group list, only when a case names one (135 FR-7).
        let library: readonly GroupSummary[] = [];
        if (args.cases.some((c) => c.steps?.some((step) => step.sharedStep !== undefined) === true)) {
            const listed = await loadGroups(client, args.projectId);
            if (!listed.ok) return listed.output;
            library = listed.library.all;
        }
        const prefailed = new Map<string, ServerRow>();
        const prepared: PreparedCase[] = [];
        for (const c of args.cases) {
            const settled = prepareSteps(c.steps, library);
            if (settled.ok) prepared.push({ ...c, ...(settled.steps !== undefined ? { steps: settled.steps } : { steps: undefined }) });
            else prefailed.set(c.sourceId, { sourceId: c.sourceId, outcome: 'failed', code: 'shared_step_not_found', reason: settled.reason });
        }
        if (bulk) return syncByServer(client, args.projectId, prepared, args.confirmWrites, prefailed, args.cases.map((c) => c.sourceId));
        const cases = prepared;

        // ---- read: what exists, what the project defines ---------------------------------------------
        const existing = await scanExisting(client, args.projectId);
        if (!existing.ok) return existing.output;
        const tree = await loadFolderIndex(client, args.projectId);
        if (!tree.ok) return tree.output;
        let defs: ReadonlyMap<string, FieldDefinition> | undefined;
        if (cases.some((c) => c.customProperties !== undefined)) {
            const loaded = await loadFieldDefinitions(client, args.projectId);
            if (!loaded.ok) return loaded.output;
            defs = loaded.byKey;
        }
        const refsWanted = [...new Set(cases.flatMap((c) => c.requirements ?? []))];
        const requirements = refsWanted.length > 0 ? await resolveRequirementRefs(client, args.projectId, refsWanted) : undefined;
        if (requirements && !requirements.ok) return requirements.output;

        // ---- plan every case (reads only) ------------------------------------------------------------
        const planned: Array<Plan | { stop: ToolOutput }> = await pool(cases, CONCURRENCY, (input) =>
            planCase(client, args.projectId, input, existing, tree.index, defs, requirements)
        );
        const stopped = planned.find((p): p is { stop: ToolOutput } => 'stop' in p);
        if (stopped) return stopped.stop;
        const plans = planned as Plan[];

        const writes = plans.filter((p) => p.kind === 'create' || p.kind === 'update').length;
        const outcomeOf = (p: Plan, preview: boolean): Result => ({
            sourceId: p.input.sourceId,
            outcome: p.kind === 'create' ? 'created' : p.kind === 'update' ? 'updated' : p.kind === 'unchanged' ? 'unchanged' : 'failed',
            ...(p.kind === 'failed' ? { reason: p.reason ?? 'failed' } : {}),
            ...(p.kind === 'update' ? { changed: describeChanges(p) } : {}),
            ...(preview && (p.kind === 'create' || p.kind === 'update') ? { note: p.kind === 'create' ? 'would be created' : 'would be updated' } : {}),
            ...(p.unresolvedRequirements.length > 0 ? { requirementsNotFound: p.unresolvedRequirements } : {}),
        });

        // ---- preview above the threshold ---------------------------------------------------------------
        if (writes > CONFIRM_WRITES_ABOVE && args.confirmWrites !== writes) {
            return JSON.stringify(
                {
                    preview: true,
                    wouldCreate: plans.filter((p) => p.kind === 'create').length,
                    wouldUpdate: plans.filter((p) => p.kind === 'update').length,
                    unchanged: plans.filter((p) => p.kind === 'unchanged').length,
                    failed: plans.filter((p) => p.kind === 'failed').length,
                    next: `Nothing was written. This batch would write ${writes} cases. Repeat the same call with confirmWrites: ${writes} to apply it.`,
                    results: plans.map((p) => outcomeOf(p, true)),
                },
                null,
                2
            );
        }

        // ---- write -----------------------------------------------------------------------------------
        const folderIds = new Map<string, string>();
        const pending = plans.filter((p) => p.kind === 'create' || p.kind === 'update');
        const results = new Map<string, Result>(plans.filter((p) => p.kind === 'unchanged' || p.kind === 'failed').map((p) => [p.input.sourceId, outcomeOf(p, false)]));
        let halted: string | undefined;

        // Folders first, once per distinct path (AC-8.7).
        const paths = new Map<string, readonly string[]>();
        for (const p of pending) if (p.folder?.path !== undefined) paths.set(pathKey(p.folder.path), p.folder.path);
        const failedPaths = new Map<string, string>();
        for (const [key, path] of paths) {
            const ensured = await ensureFolderPath(client, args.projectId, path as string[]);
            if (ensured.ok) folderIds.set(key, ensured.folderId);
            else failedPaths.set(key, describeRefusal(ensured.output));
        }

        await pool(pending, CONCURRENCY, async (p): Promise<void> => {
            const id = p.input.sourceId;
            if (halted !== undefined) {
                results.set(id, { sourceId: id, outcome: 'not_attempted', reason: halted });
                return;
            }
            if (p.folder?.path !== undefined && failedPaths.has(pathKey(p.folder.path))) {
                results.set(id, { sourceId: id, outcome: 'failed', reason: `folder: ${failedPaths.get(pathKey(p.folder.path))}` });
                return;
            }
            const folderId = p.folder?.path !== undefined ? folderIds.get(pathKey(p.folder.path)) : p.folder?.id;
            const done = await writeCase(client, args.projectId, p, folderId);
            results.set(id, done.result);
            if (done.halt !== undefined) halted = done.halt;
        });

        const ordered = plans.map((p) => results.get(p.input.sourceId) as Result);
        const count = (o: Outcome): number => ordered.filter((r) => r.outcome === o).length;
        return JSON.stringify(
            {
                created: count('created'),
                updated: count('updated'),
                unchanged: count('unchanged'),
                failed: count('failed'),
                notAttempted: count('not_attempted'),
                ...(halted !== undefined ? { stoppedBecause: halted } : {}),
                ...(existing.complete ? {} : { note: 'The project has more cases than the scan covers; cases beyond it were looked up one by one.' }),
                results: ordered,
            },
            null,
            2
        );
};

/** Decide what one case needs. Reads only; never writes. */
const planCase = async (
    client: QcLinkClient,
    projectId: string,
    input: PreparedCase,
    existing: { bySource: Map<string, Row[]>; complete: boolean },
    folders: FolderIndex,
    defs: ReadonlyMap<string, FieldDefinition> | undefined,
    requirements: { byRef: Map<string, string> } | undefined
): Promise<Plan | { stop: ToolOutput }> => {
    const plan: Plan = { input, kind: 'create', changes: {}, linkIds: [], unresolvedRequirements: [] };
    const fail = (reason: string): Plan => ({ ...plan, kind: 'failed', reason });

    // Custom values: checked before anything is sent for this case.
    let custom: Record<string, unknown> | undefined;
    if (input.customProperties !== undefined && defs) {
        const resolved = resolveCustomProperties(defs, input.customProperties, { creating: false });
        if (!resolved.ok) return fail(`custom fields: ${resolved.errors.join(' ')}`);
        custom = resolved.values;
    }
    if (input.folderId !== undefined && folders.pathOf(input.folderId) === undefined) return fail(`folderId ${input.folderId} is not a folder of this project`);

    // Requirements the case should cover.
    const wantedReqs: string[] = [];
    for (const ref of input.requirements ?? []) {
        const id = requirements?.byRef.get(ref);
        if (id !== undefined) wantedReqs.push(id);
        else plan.unresolvedRequirements.push(ref);
    }

    // Does the case exist?
    let found = existing.bySource.get(input.sourceId) ?? [];
    if (found.length === 0 && !existing.complete) {
        const looked = await findBySource(client, projectId, input.sourceId);
        if (!looked.ok) return { stop: looked.output };
        found = looked.found ? [looked.found] : [];
    }
    if (found.length > 1) {
        const keys = found.map((r) => (typeof r.key === 'string' ? r.key : String(r.id))).join(', ');
        return fail(`ambiguous: source ID ${input.sourceId} is held by ${found.length} cases (${keys})`);
    }

    if (found.length === 0) {
        plan.kind = 'create';
        plan.linkIds = [...new Set(wantedReqs)];
        if (input.folderPath !== undefined) plan.folder = { path: input.folderPath };
        else if (input.folderId !== undefined) plan.folder = { id: input.folderId };
        if (custom !== undefined && defs) {
            const asCreate = resolveCustomProperties(defs, input.customProperties ?? {}, { creating: true });
            if (!asCreate.ok) return fail(`custom fields: ${asCreate.errors.join(' ')}`);
            plan.changes.customProperties = asCreate.values;
        }
        return plan;
    }

    // An existing case is read in full: the comparison needs what it holds now.
    const row = found[0] as Row;
    const answer = await client.get(`/projects/${projectId}/test-cases/${String(row.id)}`);
    if (!answer.ok) {
        if (answer.failure.kind === 'not_found') return fail('the case disappeared while syncing');
        return { stop: refusal(answer.failure) };
    }
    const raw = (unwrap<unknown>(answer.data) ?? {}) as Row;
    plan.raw = raw;
    plan.changes = diffCase(raw, {
        title: input.title,
        description: input.description,
        preconditions: input.preconditions,
        expectedResult: input.expectedResult,
        priority: input.priority,
        status: input.status,
        automationStatus: input.automationStatus,
        automationStatusReason: input.automationStatusReason,
        steps: input.steps,
        labels: input.labels,
    });
    if (custom !== undefined) {
        if (client.supports('caseCustomPropertiesPatch')) {
            // Contract 2.23 (this path runs below 2.24): QC-Link merges; send only what differs (FR-2).
            const patch = diffCustomValues(raw.customProperties, custom);
            if (Object.keys(patch).length > 0) plan.changes.customPropertiesPatch = patch;
        } else {
            const { merged, changed } = mergeCustomValues(raw.customProperties, custom);
            if (changed) plan.changes.customProperties = merged;
        }
    }
    // Where the case is now, compared with where it should be — before creating any folder.
    const here = typeof raw.folderId === 'string' ? raw.folderId : undefined;
    if (input.folderId !== undefined && input.folderId !== here) plan.folder = { id: input.folderId };
    if (input.folderPath !== undefined) {
        const now = folders.pathOf(here);
        const same = now !== undefined && now.length === input.folderPath.length && now.every((n, i) => n.toLowerCase() === input.folderPath?.[i]?.toLowerCase());
        if (!same) plan.folder = { path: input.folderPath };
    }
    const covered = new Set(coveredBy(raw).map((r) => r.id));
    plan.linkIds = [...new Set(wantedReqs)].filter((id) => !covered.has(id));

    plan.kind = Object.keys(plan.changes).length > 0 || plan.folder !== undefined || plan.linkIds.length > 0 ? 'update' : 'unchanged';
    return plan;
};

const describeChanges = (p: Plan): string[] => [
    ...Object.keys(p.changes).map((name) => (name === 'customPropertiesPatch' ? 'customProperties' : name)),
    ...(p.folder !== undefined ? ['folder'] : []),
    ...(p.linkIds.length > 0 ? ['requirements'] : []),
];

/** Make one case's writes. A refusal that would hit every remaining case halts the batch. */
const writeCase = async (
    client: QcLinkWriteClient,
    projectId: string,
    plan: Plan,
    folderId: string | undefined
): Promise<{ result: Result; halt?: string }> => {
    const { input } = plan;
    const sourceId = input.sourceId;
    const fail = (failure: { kind: string; message: string }): { result: Result; halt?: string } => {
        // A refusal about the token, the role or the rate limit would meet every remaining case too.
        const halting = ['unauthenticated', 'token_read_only', 'rate_limited', 'refused'].includes(failure.kind);
        return {
            result: { sourceId, outcome: 'failed', reason: `${failure.kind}: ${failure.message}`.slice(0, 300) },
            ...(halting ? { halt: `${failure.kind} — the cases after it were not attempted` } : {}),
        };
    };

    let caseId: string;
    let key: string | undefined;
    if (plan.kind === 'create') {
        const labels = [...new Set([...(input.labels ?? []), sourceLabel(sourceId)])];
        const made = await client.post(`/projects/${projectId}/test-cases`, {
            title: input.title,
            status: input.status ?? 'ready',
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.preconditions !== undefined ? { preconditions: input.preconditions } : {}),
            ...(input.expectedResult !== undefined ? { expectedResult: input.expectedResult } : {}),
            ...(input.steps !== undefined ? { steps: input.steps } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            labels,
            ...(input.automationStatus !== undefined ? { automationStatus: input.automationStatus } : {}),
            ...(input.automationStatusReason !== undefined ? { automationStatusReason: input.automationStatusReason } : {}),
            ...(folderId !== undefined ? { folderId } : {}),
            ...(plan.changes.customProperties !== undefined ? { customProperties: plan.changes.customProperties } : {}),
        });
        if (!made.ok) return fail(made.failure);
        const row = (unwrap<unknown>(made.data) ?? {}) as Row;
        caseId = String(row.id);
        key = typeof row.key === 'string' ? row.key : undefined;
    } else {
        const raw = plan.raw as Row;
        caseId = String(raw.id);
        key = typeof raw.key === 'string' ? raw.key : undefined;
        const body = {
            ...plan.changes,
            ...(folderId !== undefined ? { folderId } : {}),
        };
        if (Object.keys(body).length > 0) {
            const version = typeof raw.currentVersionNumber === 'number' ? raw.currentVersionNumber : undefined;
            const put = await client.put(`/projects/${projectId}/test-cases/${caseId}`, { ...body, ...(version !== undefined ? { expectedVersionNumber: version } : {}) });
            if (!put.ok) return fail(put.failure);
        }
    }

    let note: string | undefined;
    if (plan.linkIds.length > 0) {
        const linked = await client.post(`/projects/${projectId}/test-cases/${caseId}/link-requirements`, { requirementIds: plan.linkIds });
        if (!linked.ok) return { result: { sourceId, key, outcome: plan.kind === 'create' ? 'created' : 'updated', changed: describeChanges(plan), note: `the case was saved but linking requirements failed: ${linked.failure.kind}` } };
        const again = await client.get(`/projects/${projectId}/test-cases/${caseId}`);
        if (again.ok) {
            const have = new Set(coveredBy((unwrap<unknown>(again.data) ?? {}) as Row).map((r) => r.id));
            const missing = plan.linkIds.filter((id) => !have.has(id));
            if (missing.length > 0) note = `${missing.length} requirement link(s) were not applied by QC-Link`;
        }
    }
    return {
        result: {
            sourceId,
            key,
            outcome: plan.kind === 'create' ? 'created' : 'updated',
            ...(plan.kind === 'update' ? { changed: describeChanges(plan) } : {}),
            ...(note !== undefined ? { note } : {}),
            ...(plan.unresolvedRequirements.length > 0 ? { requirementsNotFound: plan.unresolvedRequirements } : {}),
        },
    };
};


// ---- contract 2.24: QC-Link's own sync (feature 134 FR-6, FR-7) ----------------------------------------------

/** What each failure code means, in words an assistant can act on (134 AC-6.3). */
const FAILURE_WORDS: Record<string, string> = {
    deleted_match: 'the source ID matches a case that was deleted; nothing was revived',
    conflict: 'another request created a case with this source ID at the same moment; run the sync again',
    folder_not_found: 'the folder named is not a folder of this project',
    requirement_not_found: 'a requirement named does not exist in this project',
    invalid_custom_properties: 'a custom-field value or name was not accepted',
    validation_error: 'QC-Link did not accept the case as given',
    shared_step_not_found: 'a shared step group named is not a live group of this project',
    version_conflict: 'someone saved this case since the version you named, so it was not written; read it with get_test_case, or send it again without expectedVersionNumber to overwrite',
};

interface ServerRow {
    sourceId: string;
    outcome: string;
    key?: string | null;
    changed?: string[];
    reason?: string;
    code?: string;
    versionNumber?: number;
    changes?: Record<string, unknown>;
    storedVersionNumber?: number;
    updatedById?: string | null;
    updatedAt?: string;
    notes?: string[];
}

const toServerRow = (raw: unknown): ServerRow => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        sourceId: String(r.sourceId ?? ''),
        outcome: typeof r.outcome === 'string' ? r.outcome : 'failed',
        ...(typeof r.key === 'string' ? { key: r.key } : {}),
        ...(Array.isArray(r.changed) ? { changed: r.changed.filter((c): c is string => typeof c === 'string') } : {}),
        ...(typeof r.reason === 'string' ? { reason: r.reason } : {}),
        ...(typeof r.code === 'string' ? { code: r.code } : {}),
        ...(typeof r.versionNumber === 'number' ? { versionNumber: r.versionNumber } : {}),
        ...(r.changes !== null && typeof r.changes === 'object' && !Array.isArray(r.changes) ? { changes: r.changes as Record<string, unknown> } : {}),
        ...(typeof r.storedVersionNumber === 'number' ? { storedVersionNumber: r.storedVersionNumber } : {}),
        ...(typeof r.updatedById === 'string' || r.updatedById === null ? { updatedById: r.updatedById } : {}),
        ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
        ...(Array.isArray(r.notes) ? { notes: r.notes.filter((n): n is string => typeof n === 'string') } : {}),
    };
};

/**
 * One case in the shape QC-Link's sync takes, requirements by id or key. Labels: the caller's named labels are
 * authoritative (plus the source label, D-1); when none were named they are omitted, so an existing case keeps
 * the labels it has and a repeat is `unchanged`. `addSourceLabel` is set only for cases the dry run reported as
 * created, so a new case still carries `source:<id>` for older readers.
 */
const toSyncCase = (c: PreparedCase, addSourceLabel: boolean): Record<string, unknown> => ({
    sourceId: c.sourceId,
    title: c.title,
    ...(c.description !== undefined ? { description: c.description } : {}),
    ...(c.preconditions !== undefined ? { preconditions: c.preconditions } : {}),
    ...(c.expectedResult !== undefined ? { expectedResult: c.expectedResult } : {}),
    ...(c.steps !== undefined ? { steps: c.steps } : {}),
    ...(c.priority !== undefined ? { priority: c.priority } : {}),
    ...(c.status !== undefined ? { status: c.status } : {}),
    ...(c.labels !== undefined ? { labels: [...new Set([...c.labels, sourceLabel(c.sourceId)])] } : addSourceLabel ? { labels: [sourceLabel(c.sourceId)] } : {}),
    ...(c.automationStatus !== undefined ? { automationStatus: c.automationStatus } : {}),
    ...(c.automationStatusReason !== undefined ? { automationStatusReason: c.automationStatusReason } : {}),
    ...(c.folderPath !== undefined ? { folderPath: c.folderPath } : {}),
    ...(c.folderId !== undefined ? { folderId: c.folderId } : {}),
    ...(c.customProperties !== undefined ? { customProperties: c.customProperties } : {}),
    ...(c.requirements !== undefined ? { requirementIds: c.requirements } : {}),
    ...provenanceWire(c),
    ...(c.expectedVersionNumber !== undefined ? { expectedVersionNumber: c.expectedVersionNumber } : {}),
});

const describeRow = (row: ServerRow): Result => {
    const words = row.code !== undefined ? FAILURE_WORDS[row.code] : undefined;
    const detail = row.reason !== undefined && row.reason !== row.code ? ` (${row.reason})` : '';
    return {
        sourceId: row.sourceId,
        outcome: row.outcome === 'created' || row.outcome === 'updated' || row.outcome === 'unchanged' ? row.outcome : 'failed',
        ...(typeof row.key === 'string' ? { key: row.key } : {}),
        ...(row.versionNumber !== undefined && (row.outcome === 'created' || row.outcome === 'updated' || row.outcome === 'unchanged') ? { versionNumber: row.versionNumber } : {}),
        ...(row.outcome === 'updated' && row.changed !== undefined ? { changed: row.changed } : {}),
        ...(row.outcome === 'updated' && row.changes !== undefined ? { changes: row.changes } : {}),
        ...(row.outcome === 'failed' || (row.outcome !== 'created' && row.outcome !== 'updated' && row.outcome !== 'unchanged')
            ? { reason: row.code !== undefined ? `${row.code}: ${words ?? 'QC-Link reported a failure'}${detail}` : (row.reason ?? 'failed') }
            : {}),
        ...(row.code === 'version_conflict'
            ? { ...(row.storedVersionNumber !== undefined ? { storedVersionNumber: row.storedVersionNumber } : {}), updatedBy: row.updatedById ?? null, ...(row.updatedAt !== undefined ? { updatedAt: row.updatedAt } : {}) }
            : {}),
        ...(row.notes !== undefined && row.notes.length > 0 ? { notes: row.notes } : {}),
    };
};

/** One call to QC-Link's sync. A refusal is returned as received; nothing is retried (AC-6.5). */
const callSync = async (
    client: QcLinkWriteClient,
    projectId: string,
    cases: readonly PreparedCase[],
    dryRun: boolean,
    newSourceIds: ReadonlySet<string> = new Set()
): Promise<{ ok: true; rows: ServerRow[] } | { ok: false; output: ToolOutput }> => {
    const sent = await client.post(`/projects/${projectId}/test-cases/sync`, {
        sourceRepo: sourceRepo(),
        ...(dryRun ? { dryRun: true } : {}),
        cases: cases.map((c) => toSyncCase(c, newSourceIds.has(c.sourceId))),
    });
    if (!sent.ok) return { ok: false, output: refusal(sent.failure) };
    const body = unwrap<unknown>(sent.data);
    const results = (((body && typeof body === 'object' ? body : {}) as Record<string, unknown>).results ?? (sent.data as Record<string, unknown> | null)?.results) as unknown;
    if (!Array.isArray(results)) return { ok: false, output: invalidArguments('QC-Link did not return the outcome of each case.') };
    return { ok: true, rows: results.map(toServerRow) };
};

const tally = (rows: readonly ServerRow[], outcome: string): number => rows.filter((r) => r.outcome === outcome).length;

const syncByServer = async (
    client: QcLinkWriteClient,
    projectId: string,
    sendable: readonly PreparedCase[],
    confirmWrites: number | undefined,
    prefailed: ReadonlyMap<string, ServerRow>,
    order: readonly string[]
): Promise<ToolOutput> => {
    const cases = sendable;
    const repo = sourceRepo();
    // Cases whose shared step name did not resolve never reach QC-Link; they are reported in the caller's order (135 FR-7).
    const merge = (rows: readonly ServerRow[]): readonly ServerRow[] =>
        prefailed.size === 0
            ? rows
            : order.map((id) => prefailed.get(id) ?? rows.find((r) => r.sourceId === id) ?? { sourceId: id, outcome: 'failed', reason: 'QC-Link did not report this case' });
    const finish = (sent: readonly ServerRow[], extra: Record<string, unknown>): string => {
        const rows = merge(sent);
        const results = rows.map(describeRow);
        const conflicts = rows.filter((row) => row.code === 'version_conflict').length;
        const cut = results.some((r) => r.changes !== undefined && Object.values(r.changes).some((c) => (c as { truncated?: unknown } | null)?.truncated === true));
        return JSON.stringify(
            {
                created: tally(rows, 'created'),
                updated: tally(rows, 'updated'),
                unchanged: tally(rows, 'unchanged'),
                failed: results.filter((r) => r.outcome === 'failed').length,
                notAttempted: 0,
                ...(conflicts > 0 ? { versionConflicts: conflicts } : {}),
                sourceRepo: repo,
                ...(cut ? { changesNote: 'Text in changes is cut at 500 characters (truncated: true); read the case for the full value.' } : {}),
                ...extra,
                results,
            },
            null,
            2
        );
    };

    // Every case failed locally: nothing to ask QC-Link (no request is made).
    if (cases.length === 0) return finish([], {});

    // The one-time adoption pass: cases this server made before source IDs existed get theirs first, so the
    // sync recognises them and creates no duplicate (FR-7). The read comes first; nothing is written yet.
    let toAdopt: AdoptionRow[] = [];
    if (!isAdopted(client, projectId)) {
        const scan = await scanForAdoption(client, projectId);
        if (!scan.ok) return scan.output;
        toAdopt = scan.rows;
        if (toAdopt.length === 0) markAdopted(client, projectId);
    }
    const adoptionNote = (adopted: number, conflicts: string[]): Record<string, unknown> => ({
        adopted,
        ...(conflicts.length > 0 ? { adoptionConflicts: conflicts, adoptionNote: 'These cases hold a source label whose source ID another case already uses; they were left alone.' } : {}),
    });
    const adopt = async (): Promise<{ ok: true; extra: Record<string, unknown> } | { ok: false; output: ToolOutput }> => {
        if (toAdopt.length === 0) return { ok: true, extra: adoptionNote(0, []) };
        const done = await adoptRows(client, projectId, toAdopt, repo);
        if (!done.ok) return done;
        const extra = adoptionNote(done.adopted, done.conflicts);
        toAdopt = [];
        return { ok: true, extra };
    };

    // QC-Link's own dry run always comes first: it says what would be written, and which cases are new (they get
    // the source label; existing ones keep their labels). Pending adoptions are written before it only when the
    // call needs no confirmation (at most 50 cases) or has been confirmed, because a preview writes nothing (AC-7.6).
    let adoptedExtra: Record<string, unknown> = adoptionNote(0, []);
    if (toAdopt.length > 0 && (cases.length <= CONFIRM_WRITES_ABOVE || confirmWrites !== undefined)) {
        const adopted = await adopt();
        if (!adopted.ok) return adopted.output;
        adoptedExtra = adopted.extra;
    }
    const pending = new Set(toAdopt.map((r) => r.sourceId));
    const dry = await callSync(client, projectId, cases, true);
    if (!dry.ok) return dry.output;
    // A case still waiting to be adopted looks new to the dry run; it will be matched once adopted.
    const wouldCreate = dry.rows.filter((r) => r.outcome === 'created' && !pending.has(r.sourceId)).length;
    const wouldUpdate = tally(dry.rows, 'updated');
    const writes = wouldCreate + wouldUpdate;

    if (writes > CONFIRM_WRITES_ABOVE && confirmWrites !== writes) {
        return JSON.stringify(
            {
                preview: true,
                sourceRepo: repo,
                wouldCreate,
                wouldUpdate,
                unchanged: tally(dry.rows, 'unchanged'),
                failed: merge(dry.rows).filter((row) => row.outcome === 'failed').length,
                ...(toAdopt.length > 0 ? { wouldAdopt: toAdopt.length } : adoptedExtra.adopted !== 0 ? adoptedExtra : {}),
                next: `Nothing in this batch was written. It would write ${writes} cases${toAdopt.length > 0 ? `, after giving ${toAdopt.length} existing case(s) their source ID` : ''}. Repeat the same call with confirmWrites: ${writes} to apply it.`,
                results: merge(dry.rows).map((row) => ({
                    ...describeRow(row),
                    ...(row.outcome === 'created' || row.outcome === 'updated'
                        ? { note: pending.has(row.sourceId) ? 'exists with its label only; it will be given its source ID, then compared' : row.outcome === 'created' ? 'would be created' : 'would be updated' }
                        : {}),
                })),
            },
            null,
            2
        );
    }

    // Nothing to write (a repeat sync): the dry run is the answer, and no write call is made.
    if (writes === 0 && toAdopt.length === 0) return finish(dry.rows, adoptedExtra);

    if (toAdopt.length > 0) {
        const adopted = await adopt();
        if (!adopted.ok) return adopted.output;
        adoptedExtra = adopted.extra;
    }
    const created = new Set(dry.rows.filter((r) => r.outcome === 'created' && !pending.has(r.sourceId)).map((r) => r.sourceId));
    const real = await callSync(client, projectId, cases, false, created);
    if (!real.ok) return real.output;
    return finish(real.rows, adoptedExtra);
};

type LinkRow = Record<string, unknown> & { sourceId?: unknown; outcome?: unknown };

/**
 * Feature 136 FR-6 — `automationLinks` on a sync, applied **after** the sync settles (the sync body never carries one).
 *
 * The whole payload is planned first against one read of the registered repositories (NFR-1, AC-6.3); the sync then
 * runs on the cases stripped of their links, so every existing path is untouched (AC-6.7). Per case that was written
 * (created, updated or unchanged) its links are ensured — one lookup of the case by its source ID (a sync row carries
 * no id a link can be made under), one read of its links, one POST per link needed. A case the sync did not write gets
 * no attempt. A preview writes nothing and lists the links each case would gain (AC-6.5). A link problem is reported on
 * its case and never fails it (T-4); status and links are compared and only warned about (FR-7).
 */
const syncWithLinks = async (client: QcLinkWriteClient, args: SyncArgs): Promise<ToolOutput> => {
    const wanting = args.cases.filter((c) => c.automationLinks !== undefined);
    if (wanting.length === 0) return syncCases(client, args);

    const registered = await registeredSlugs(client, args.projectId);
    const plans = new Map<string, LinkPlan>(wanting.map((c) => [c.sourceId, planLinks(c.automationLinks ?? [], registered, client.supports('automationCaseIdShapes'))]));
    const statusOf = new Map(wanting.map((c) => [c.sourceId, c.automationStatus]));
    const stripped = args.cases.map((c) => {
        const { automationLinks, ...rest } = c;
        void automationLinks;
        return rest;
    });

    const settled = await syncCases(client, { ...args, cases: stripped });
    if (typeof settled !== 'string') return settled;
    let body: Record<string, unknown>;
    try {
        body = JSON.parse(settled) as Record<string, unknown>;
    } catch {
        return settled;
    }
    const rows = Array.isArray(body.results) ? (body.results as LinkRow[]) : undefined;
    if (rows === undefined) return settled;

    // AC-6.5 — a preview writes nothing: say which links each case would gain.
    if (body.preview === true) {
        for (const row of rows) {
            const plan = plans.get(String(row.sourceId));
            if (plan === undefined) continue;
            const would = new Map<string, Record<string, unknown>>();
            for (const v of plan.valid) would.set(`${v.repo}\u0001${v.caseId}`, { repo: v.repo, caseId: v.caseId, outcome: 'would_link' });
            for (const r of plan.rejected) would.set(`${r.repo}\u0001${r.caseId}`, publicOutcome(r));
            row.links = plan.inputs.map((i) => would.get(`${i.repo}\u0001${i.caseId}`)).filter((x): x is Record<string, unknown> => x !== undefined);
        }
        return JSON.stringify(body, null, 2);
    }

    const tally = { linked: 0, unchanged: 0, not_linked: 0 };
    await pool(
        rows.filter((row) => plans.has(String(row.sourceId))),
        CONCURRENCY,
        async (row): Promise<void> => {
            const sourceId = String(row.sourceId);
            const plan = plans.get(sourceId) as LinkPlan;
            const written = row.outcome === 'created' || row.outcome === 'updated' || row.outcome === 'unchanged';
            let outcomes;
            let links: Parameters<typeof statusWarnings>[1] = [];
            if (!written) {
                outcomes = plan.inputs.map((i) => ({ repo: i.repo, caseId: i.caseId, outcome: 'not_linked' as const, reason: 'the case was not written by this sync, so its links were not attempted' }));
            } else if (plan.valid.length === 0) {
                outcomes = (await applyLinks(client, args.projectId, '', plan, [])).outcomes;
            } else {
                const found = await findBySource(client, args.projectId, sourceId);
                if (!found.ok || found.found === undefined || typeof found.found.id !== 'string') {
                    outcomes = plan.inputs.map((i) => ({ repo: i.repo, caseId: i.caseId, outcome: 'not_linked' as const, reason: 'the case could not be found by its source ID after the sync, so its links were not made' }));
                } else {
                    const done = await applyLinks(client, args.projectId, found.found.id, plan, undefined);
                    outcomes = done.outcomes;
                    links = done.links;
                }
            }
            for (const o of outcomes) tally[o.outcome] += 1;
            row.links = outcomes.map(publicOutcome);
            if (written) row.warnings = statusWarnings(statusOf.get(sourceId), links);
        }
    );
    body.linksMade = tally.linked;
    body.linksUnchanged = tally.unchanged;
    body.linksNotMade = tally.not_linked;
    return JSON.stringify(body, null, 2);
};
