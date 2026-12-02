import { z } from 'zod';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import { toRequirementSummary, unwrap, unwrapCollection } from '../mappers/entities.js';
import { findIssuesOfCase } from './caseReads.js';
import { locateCase, type CaseSelector } from './caseSupport.js';
import { defineWriteTool, refusal, type ToolOutput } from './types.js';

/**
 * Linking a case to requirements and to issues (feature 131 FR-6, FR-7).
 *
 * QC-Link answers 200 to both link calls even when it skipped an id (another project's, unknown, deleted),
 * so neither tool trusts the answer: each reads the result back and names whatever did not take.
 */

const ACTIONS = ['add', 'drop'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const caseSelector = {
    testCaseId: z.string().min(1).optional(),
    key: z.string().trim().min(1).max(100).optional().describe('The case\'s key, such as ECOM-142.'),
    sourceId: z.string().trim().min(1).max(80).optional().describe('The ID in the source repository, such as TC-ACH-001.'),
};

const REQUIREMENT_PAGES_MAX = 10;

/** Why QC-Link skipped an id, in words (feature 134 AC-1.2); an unrecognised reason is shown as received. */
const SKIP_REASONS: Record<string, string> = {
    not_found: 'no such item exists (or it is not visible to you)',
    deleted: 'it has been deleted',
    other_project: 'it belongs to another project',
    already_linked: 'it was already linked',
    not_linked: 'it was not linked',
};

export interface SkippedLink {
    readonly id: string;
    readonly reason: string;
    readonly text: string;
}

/** QC-Link's `linked` / `unlinked` and `skipped` lists, read from a link answer (contract 2.23). */
export const readLinkResult = (
    body: unknown,
    key: 'linked' | 'unlinked'
): { done: string[]; skipped: SkippedLink[] } => {
    const r = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const done = Array.isArray(r[key]) ? (r[key] as unknown[]).filter((id): id is string => typeof id === 'string') : [];
    const skipped: SkippedLink[] = [];
    if (Array.isArray(r.skipped)) {
        for (const entry of r.skipped) {
            const e = (entry ?? {}) as Record<string, unknown>;
            const reason = typeof e.reason === 'string' ? e.reason : 'unknown';
            skipped.push({ id: String(e.id ?? ''), reason, text: SKIP_REASONS[reason] ?? reason });
        }
    }
    return { done, skipped };
};

export interface RequirementRow {
    readonly id: string;
    readonly number: number | undefined;
    readonly title: string | undefined;
}

/** Every requirement of the project (bounded), so a reference — id or `KEY-R12` — can be resolved against what exists. */
const loadRequirements = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; rows: RequirementRow[] } | { ok: false; output: ToolOutput }> => {
    const rows: RequirementRow[] = [];
    for (let page = 1; page <= REQUIREMENT_PAGES_MAX; page++) {
        const answer = await client.get(`/projects/${projectId}/requirements`, { page, limit: 100 });
        if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
        const { items, total } = unwrapCollection(answer.data);
        for (const item of items) {
            const r = (item ?? {}) as Record<string, unknown>;
            if (typeof r.id === 'string') rows.push({ id: r.id, number: typeof r.requirementNumber === 'number' ? r.requirementNumber : undefined, title: typeof r.title === 'string' ? r.title : undefined });
        }
        if (items.length === 0 || rows.length >= total) break;
    }
    return { ok: true, rows };
};

/** `W131-R12` → 12, when the prefix is the project's key; undefined when the reference is not of that form. */
const numberOfKey = (reference: string, projectKey: string | undefined): number | undefined => {
    const match = /^(.+)-R(\d+)$/i.exec(reference.trim());
    if (!match || projectKey === undefined || match[1]?.toLowerCase() !== projectKey.toLowerCase()) return undefined;
    return Number(match[2]);
};

/** A reference — an id or `KEY-R12` — resolved against the requirements that exist. */
export const resolveRequirementRefs = async (
    client: QcLinkClient,
    projectId: string,
    references: readonly string[]
): Promise<{ ok: true; resolved: Map<string, RequirementRow>; byRef: Map<string, string>; notFound: string[] } | { ok: false; output: ToolOutput }> => {
    const known = await loadRequirements(client, projectId);
    if (!known.ok) return known;
    let projectKey: string | undefined;
    if (references.some((r) => !UUID.test(r))) {
        const project = await client.get(`/projects/${projectId}`);
        if (!project.ok) return { ok: false, output: refusal(project.failure) };
        const row = (unwrap<unknown>(project.data) ?? {}) as Record<string, unknown>;
        projectKey = typeof row.key === 'string' ? row.key : undefined;
    }
    const resolved = new Map<string, RequirementRow>();
    const byRef = new Map<string, string>();
    const notFound: string[] = [];
    for (const reference of [...new Set(references)]) {
        const number = UUID.test(reference) ? undefined : numberOfKey(reference, projectKey);
        const hit = UUID.test(reference)
            ? known.rows.find((r) => r.id === reference.toLowerCase() || r.id === reference)
            : number !== undefined
              ? known.rows.find((r) => r.number === number)
              : undefined;
        if (hit === undefined) notFound.push(reference);
        else {
            resolved.set(hit.id, hit);
            byRef.set(reference, hit.id);
        }
    }
    return { ok: true, resolved, byRef, notFound };
};

export const coveredBy = (raw: Record<string, unknown>): Array<ReturnType<typeof toRequirementSummary>> =>
    Array.isArray(raw.requirements) ? raw.requirements.map(toRequirementSummary) : [];

const caseView = (raw: Record<string, unknown>): Record<string, unknown> => ({ id: raw.id, key: raw.key, title: raw.title });

export const linkTestCaseRequirements = defineWriteTool({
    name: 'link_test_case_requirements',
    description:
        'CHANGES QC-LINK: make a test case cover requirements ("add") or stop covering them ("drop"). Name the case by key, id or sourceId (exactly one) and the requirements by id or by key such as PROJ-R12. Dropping removes only the link: the case and the requirements remain. Asking for what is already so changes nothing. The answer is read back from QC-Link and names any requirement that was not linked. Nothing here deletes.',
    schema: z.object({
        projectId: z.string().min(1),
        ...caseSelector,
        action: z.enum(ACTIONS),
        requirements: z.array(z.string().trim().min(1).max(100)).min(1).max(100).describe('Requirement ids or keys (PROJ-R12).'),
    }),
    run: async (client, args) => {
        const selector: CaseSelector = { testCaseId: args.testCaseId, key: args.key, sourceId: args.sourceId };
        const located = await locateCase(client, args.projectId, selector);
        if (!located.ok) return located.output;
        const caseId = located.raw.id as string;

        const refs = await resolveRequirementRefs(client, args.projectId, args.requirements);
        if (!refs.ok) return refs.output;
        const { resolved, notFound } = refs;

        const wanted = [...resolved.keys()];
        if (client.supports('caseLinkResults')) {
            // Contract 2.23: QC-Link says what it linked and why it skipped the rest; no read-back (FR-1).
            const titleOf = (id: string): string => resolved.get(id)?.title ?? id;
            let result: { done: string[]; skipped: SkippedLink[] } = { done: [], skipped: [] };
            if (wanted.length > 0) {
                const sent = await client.post(
                    `/projects/${args.projectId}/test-cases/${caseId}/${args.action === 'add' ? 'link-requirements' : 'unlink-requirements'}`,
                    { requirementIds: wanted }
                );
                if (!sent.ok) return refusal(sent.failure);
                result = readLinkResult(sent.data, args.action === 'add' ? 'linked' : 'unlinked');
            }
            const already = result.skipped.filter((s) => s.reason === 'already_linked' || s.reason === 'not_linked');
            const notApplied = result.skipped.filter((s) => s.reason !== 'already_linked' && s.reason !== 'not_linked');
            return JSON.stringify(
                {
                    action: args.action,
                    case: caseView(located.raw),
                    changed: result.done.length,
                    ...(result.done.length === 0 && wanted.length > 0 ? { note: `Nothing was ${args.action === 'add' ? 'linked' : 'unlinked'}.` } : {}),
                    ...(already.length > 0 ? { alreadySo: already.map((s) => titleOf(s.id)) } : {}),
                    ...(notFound.length > 0 ? { notFound, notFoundNote: 'No requirement of this project matches these; nothing was linked for them.' } : {}),
                    ...(notApplied.length > 0
                        ? { skipped: notApplied.map((s) => ({ id: s.id, requirement: titleOf(s.id), reason: s.reason, why: s.text })), skippedNote: 'QC-Link skipped these.' }
                        : {}),
                },
                null,
                2
            );
        }

        const linkedNow = new Set(coveredBy(located.raw).map((r) => r.id));
        const toChange = args.action === 'add' ? wanted.filter((id) => !linkedNow.has(id)) : wanted.filter((id) => linkedNow.has(id));
        const alreadySo = wanted.filter((id) => !toChange.includes(id)).map((id) => resolved.get(id)?.title ?? id);

        let notApplied: string[] = [];
        let after = located.raw;
        if (toChange.length > 0) {
            const sent = await client.post(
                `/projects/${args.projectId}/test-cases/${caseId}/${args.action === 'add' ? 'link-requirements' : 'unlink-requirements'}`,
                { requirementIds: toChange }
            );
            if (!sent.ok) return refusal(sent.failure);
            const reread = await locateCase(client, args.projectId, { testCaseId: caseId });
            if (!reread.ok) return reread.output;
            after = reread.raw;
            const linkedAfter = new Set(coveredBy(after).map((r) => r.id));
            notApplied = toChange.filter((id) => (args.action === 'add' ? !linkedAfter.has(id) : linkedAfter.has(id))).map((id) => resolved.get(id)?.title ?? id);
        }

        return JSON.stringify(
            {
                action: args.action,
                case: caseView(after),
                changed: toChange.length - notApplied.length,
                ...(alreadySo.length > 0 ? { alreadySo } : {}),
                ...(notFound.length > 0 ? { notFound, notFoundNote: 'No requirement of this project matches these; nothing was linked for them.' } : {}),
                ...(notApplied.length > 0 ? { notApplied, notAppliedNote: 'QC-Link accepted the request but these are not (or still are) linked.' } : {}),
                covers: coveredBy(after),
            },
            null,
            2
        );
    },
});

export const linkTestCaseIssues = defineWriteTool({
    name: 'link_test_case_issues',
    description:
        'CHANGES QC-LINK: link a test case to issues ("add") or unlink it ("drop"), so each issue lists the case. Name the case by key, id or sourceId (exactly one) and the issues by id (as list_issues returns them). Dropping removes only the link. An issue that does not exist, or belongs to another project, is named and not linked. Asking for what is already so changes nothing. Nothing here deletes.',
    schema: z.object({
        projectId: z.string().min(1),
        ...caseSelector,
        action: z.enum(ACTIONS),
        issueIds: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
    }),
    run: async (client, args) => {
        const selector: CaseSelector = { testCaseId: args.testCaseId, key: args.key, sourceId: args.sourceId };
        const located = await locateCase(client, args.projectId, selector);
        if (!located.ok) return located.output;
        const caseId = located.raw.id as string;

        const changed: string[] = [];
        const alreadySo: string[] = [];
        const notFound: string[] = [];
        const notApplied: string[] = [];
        const skippedByQcLink: Array<{ id: string; reason: string; why: string }> = [];
        for (const issueId of [...new Set(args.issueIds)]) {
            if (!UUID.test(issueId)) {
                notFound.push(issueId);
                continue;
            }
            const read = await client.get(`/issues/${issueId}`);
            if (!read.ok) {
                // An unknown (or invisible) issue is named; anything else — a 403, a 429 — is shown as it came.
                if (read.failure.kind === 'not_found') {
                    notFound.push(issueId);
                    continue;
                }
                return refusal(read.failure);
            }
            const issue = (unwrap<unknown>(read.data) ?? {}) as Record<string, unknown>;
            // QC-Link does not check that the issue belongs to the case's project; this server does.
            if (issue.projectId !== undefined && issue.projectId !== args.projectId) {
                notFound.push(issueId);
                continue;
            }
            if (client.supports('caseLinkResults')) {
                // Contract 2.23: the answer lists what linked and what was skipped, with a reason; no re-read (FR-1).
                const sent = await client.post(`/issues/${issueId}/test-cases/${args.action === 'add' ? 'link' : 'unlink'}`, { testCaseIds: [caseId] });
                if (!sent.ok) return refusal(sent.failure);
                const result = readLinkResult(sent.data, args.action === 'add' ? 'linked' : 'unlinked');
                if (result.done.length > 0) changed.push(issueId);
                for (const skip of result.skipped) {
                    if (skip.reason === 'already_linked' || skip.reason === 'not_linked') alreadySo.push(issueId);
                    else skippedByQcLink.push({ id: issueId, reason: skip.reason, why: skip.text });
                }
                continue;
            }
            const linked = Array.isArray(issue.testCases) && issue.testCases.some((c) => ((c ?? {}) as Record<string, unknown>).id === caseId);
            if ((args.action === 'add') === linked) {
                alreadySo.push(issueId);
                continue;
            }
            const sent = await client.post(`/issues/${issueId}/test-cases/${args.action === 'add' ? 'link' : 'unlink'}`, { testCaseIds: [caseId] });
            if (!sent.ok) return refusal(sent.failure);
            const reread = await client.get(`/issues/${issueId}`);
            if (!reread.ok) return refusal(reread.failure);
            const after = (unwrap<unknown>(reread.data) ?? {}) as Record<string, unknown>;
            const now = Array.isArray(after.testCases) && after.testCases.some((c) => ((c ?? {}) as Record<string, unknown>).id === caseId);
            (now === (args.action === 'add') ? changed : notApplied).push(issueId);
        }

        const issues = await findIssuesOfCase(client, args.projectId, caseId);
        if (!issues.ok) return issues.output;
        return JSON.stringify(
            {
                action: args.action,
                case: caseView(located.raw),
                changed,
                ...(alreadySo.length > 0 ? { alreadySo } : {}),
                ...(notFound.length > 0 ? { notFound, notFoundNote: 'No issue of this project has these ids; nothing was linked for them.' } : {}),
                ...(notApplied.length > 0 ? { notApplied, notAppliedNote: 'QC-Link accepted the request but these are not (or still are) linked.' } : {}),
                ...(skippedByQcLink.length > 0 ? { skipped: skippedByQcLink, skippedNote: 'QC-Link skipped these.' } : {}),
                linkedIssues: issues.found.issues,
                ...(issues.found.truncated ? { linkedIssuesNote: `Only the first ${issues.found.scanned} of the project's issues were checked, so this list may be incomplete.` } : {}),
            },
            null,
            2
        );
    },
});
