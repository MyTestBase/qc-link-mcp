import { z } from 'zod';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { refusal, type ToolOutput } from './types.js';

/**
 * What the automation-link tools share (feature 136): the id rule, the registered-repository and link
 * readers, the one place a link is checked and made, and the status-vs-link warnings.
 *
 * **Warnings only (owner ruling 2026-11-11, FR-7 / T-5).** Nothing here sets or changes `automationStatus`
 * because of a link, and nothing adds or removes a link because of a status. `statusWarnings` returns text;
 * its callers put it on a result and write nothing because of it.
 */

/** T-3 — `TC-<AREA>-NNNN`: uppercase area segments and exactly four digits (backend 112 AC-2.4). What a QC-Link older than contract 2.27 accepts. */
export const AUTOMATION_CASE_ID_PATTERN = /^TC-[A-Z0-9]+(?:-[A-Z0-9]+)*-\d{4}$/;

/** Feature 137 FR-1 — capital area segments, a two-to-four-digit number and an optional letter (backend 137, contract 2.27). */
export const AUTOMATION_CASE_ID_WIDE_PATTERN = /^[A-Z]+(?:-[A-Z0-9]+)*-\d{2,4}[A-Za-z]?$/;

const STRICT_RULE = 'an automation case id is TC-<AREA>-NNNN: uppercase area segments and exactly four digits, for example TC-PO-EXP-0015';
const WIDE_RULE = 'an automation case id is capital area segments, then a two-to-four-digit number and an optional letter, for example TC-PO-EXP-0015 or MC-AT-07';

/**
 * The refusal for an id off the rule, or `undefined` when it is acceptable. The id is never repaired (AC-2.3).
 *
 * `wide` is whether the QC-Link in use is at contract 2.27 or newer (`client.supports('automationCaseIdShapes')`).
 * On an older one the four-digit rule stays, and an id the newer rule would take says so (137 FR-2) instead of
 * being called invalid. An unreadable version is not `wide` (`supportsFeature` answers no).
 */
export const caseIdProblem = (caseId: string, wide = false): string | undefined => {
    if (wide) {
        return AUTOMATION_CASE_ID_WIDE_PATTERN.test(caseId) ? undefined : `"${caseId}" is not a valid automation case id: ${WIDE_RULE}.`;
    }
    if (AUTOMATION_CASE_ID_PATTERN.test(caseId)) return undefined;
    const upgrade = AUTOMATION_CASE_ID_WIDE_PATTERN.test(caseId)
        ? ` "${caseId}" is valid on a QC-Link at API contract 2.27 or newer; this one is older or its version could not be read, so it accepts only that shape.`
        : '';
    return `"${caseId}" is not a valid automation case id: ${STRICT_RULE}.${upgrade}`;
};

export interface LinkView {
    readonly id: string;
    readonly testCaseId: string;
    readonly repo: string;
    readonly caseId: string;
    readonly verificationState: string;
    readonly staleReason: string | null;
    readonly supersededBy: string | null;
    readonly resolvedPath: string | null;
    readonly lastVerifiedAt: string | null;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** A link as QC-Link holds it (backend `AutomationLinkService.toView`), nothing added. */
export const toLinkView = (raw: unknown): LinkView => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        id: String(r.id ?? ''),
        testCaseId: String(r.testCaseId ?? ''),
        repo: String(r.repositorySlug ?? ''),
        caseId: String(r.caseId ?? ''),
        verificationState: typeof r.verificationState === 'string' ? r.verificationState : 'unverified',
        staleReason: text(r.staleReason),
        supersededBy: text(r.supersededBy),
        resolvedPath: text(r.resolvedPath),
        lastVerifiedAt: text(r.lastVerifiedAt),
    };
};

/** One link to ensure on a case: the repository's slug and the automation case id. */
export const automationLinkInput = z
    .object({
        repo: z.string().trim().min(1).max(100).describe('The registered automation repository\'s slug, such as example-playwright.'),
        caseId: z.string().trim().min(1).max(100).describe('The automation case id: TC-<AREA>-NNNN such as TC-PO-EXP-0015; on QC-Link API contract 2.27 or newer also a two-to-four-digit number and an optional letter, such as MC-AT-07.'),
    })
    .strict();
export type AutomationLinkInput = z.infer<typeof automationLinkInput>;

export const AUTOMATION_LINKS_DESCRIPTION =
    'Automation links to ensure on the case: [{repo, caseId}]. Links are added, never removed (use unlink_automation); a link already there is left as it is, and a link that cannot be made is reported on the case, which is still written. automationStatus is never changed because of a link.';

export const automationLinksField = z.array(automationLinkInput).min(1).max(20).optional().describe(AUTOMATION_LINKS_DESCRIPTION);

/** AC-8.2 — a 404 on a project-wide automation read is an unknown project or a QC-Link without these routes. */
export const notOffered = (failure: { kind: string; message: string }): ToolOutput =>
    failure.kind === 'not_found'
        ? refusal({
              kind: 'unsupported',
              message: 'QC-Link did not find this project\'s automation data: either the project does not exist or this QC-Link does not offer automation links. Nothing was changed.',
          })
        : refusal(failure);

export const loadRepositories = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; slugs: string[] } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(`/projects/${projectId}/automation/repositories`);
    if (!answer.ok) return { ok: false, output: notOffered(answer.failure) };
    const slugs = unwrapCollection(answer.data)
        .items.map((row) => (row as Record<string, unknown> | null)?.slug)
        .filter((slug): slug is string => typeof slug === 'string' && slug !== '');
    return { ok: true, slugs };
};

export const loadCaseLinks = async (
    client: QcLinkClient,
    projectId: string,
    testCaseId: string
): Promise<{ ok: true; links: LinkView[] } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(`/projects/${projectId}/test-cases/${testCaseId}/automation-links`);
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    return { ok: true, links: unwrapCollection(answer.data).items.map(toLinkView) };
};

export const loadProjectLinks = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; links: LinkView[] } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(`/projects/${projectId}/automation/links`);
    if (!answer.ok) return { ok: false, output: notOffered(answer.failure) };
    return { ok: true, links: unwrapCollection(answer.data).items.map(toLinkView) };
};

export type LinkOutcomeKind = 'linked' | 'unchanged' | 'not_linked';
export interface LinkOutcome {
    readonly repo: string;
    readonly caseId: string;
    readonly outcome: LinkOutcomeKind;
    readonly linkId?: string;
    readonly reason?: string;
    /** What QC-Link said, for a caller that shows it as received (AC-8.1). Not part of any reply: use `publicOutcome`. */
    readonly failure?: { readonly kind: string; readonly message: string };
}

/** An outcome as a reply carries it — without the raw failure. */
export const publicOutcome = (outcome: LinkOutcome): Omit<LinkOutcome, 'failure'> => {
    const { failure, ...rest } = outcome;
    void failure;
    return rest;
};

/**
 * FR-6 / AC-6.3 — the whole payload is checked here, before any case is written: the id against the rule
 * and the slug against the registered list. Rejected links are reported and skipped; nothing is thrown, and
 * the same link named twice is made once.
 */
export const checkLinkInputs = (
    inputs: readonly AutomationLinkInput[],
    registered: readonly string[],
    wide = false
): { valid: AutomationLinkInput[]; rejected: LinkOutcome[] } => {
    const valid: AutomationLinkInput[] = [];
    const rejected: LinkOutcome[] = [];
    const seen = new Set<string>();
    for (const input of inputs) {
        const idProblem = caseIdProblem(input.caseId, wide);
        if (idProblem !== undefined) {
            rejected.push({ repo: input.repo, caseId: input.caseId, outcome: 'not_linked', reason: idProblem });
            continue;
        }
        if (!registered.includes(input.repo)) {
            const list = registered.length === 0 ? 'No automation repository is registered in this project; register one in QC-Link (Automation tab) first.' : `The project's registered repositories are: ${registered.join(', ')}.`;
            rejected.push({ repo: input.repo, caseId: input.caseId, outcome: 'not_linked', reason: `"${input.repo}" is not a registered automation repository. ${list}` });
            continue;
        }
        const key = `${input.repo}\u0001${input.caseId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        valid.push(input);
    }
    return { valid, rejected };
};

/**
 * Make each link that is not already there — the one place a link is written (FR-2, FR-6).
 *
 * QC-Link answers a repeated link with a 409 rather than an upsert, so idempotency is the caller's read of
 * the case's links (`existing`); a 409 that still arrives (the link appeared in between) is `unchanged`.
 * A refusal is reported on its link and **never thrown**: a link must not lose the case it belongs to (T-4).
 * Links are only ever added here (AC-6.4).
 */
export const ensureLinks = async (
    client: QcLinkWriteClient,
    projectId: string,
    testCaseId: string,
    wanted: readonly AutomationLinkInput[],
    existing: readonly LinkView[]
): Promise<{ outcomes: LinkOutcome[]; links: LinkView[] }> => {
    const links = [...existing];
    const outcomes: LinkOutcome[] = [];
    for (const want of wanted) {
        const there = links.find((l) => l.repo === want.repo && l.caseId === want.caseId);
        if (there !== undefined) {
            outcomes.push({ repo: want.repo, caseId: want.caseId, outcome: 'unchanged', linkId: there.id });
            continue;
        }
        const made = await client.post(`/projects/${projectId}/test-cases/${testCaseId}/automation-links`, { repositorySlug: want.repo, caseId: want.caseId });
        if (made.ok) {
            const created = toLinkView(unwrap<unknown>(made.data));
            links.push(created);
            outcomes.push({ repo: want.repo, caseId: want.caseId, outcome: 'linked', ...(created.id !== '' ? { linkId: created.id } : {}) });
        } else if (made.failure.kind === 'conflict' && made.failure.status === 409) {
            outcomes.push({ repo: want.repo, caseId: want.caseId, outcome: 'unchanged' });
        } else {
            outcomes.push({ repo: want.repo, caseId: want.caseId, outcome: 'not_linked', reason: `${made.failure.kind}: ${made.failure.message}`.slice(0, 300), failure: { kind: made.failure.kind, message: made.failure.message } });
        }
    }
    return { outcomes, links };
};

export interface StatusWarning {
    readonly code: 'automated_without_link' | 'link_on_not_automated' | 'stale_link';
    readonly message: string;
}

/**
 * FR-7 — where a case's automation status and its links look inconsistent. **Reports, never acts**
 * (AC-7.5, AC-7.6). The server cannot see a repository's `fixme` line, so a valid link on a skipped test is
 * not warned about (AC-7.4); the caller says so in `automationStatusReason`.
 */
export const statusWarnings = (automationStatus: string | undefined, links: readonly LinkView[]): StatusWarning[] => {
    const warnings: StatusWarning[] = [];
    if ((automationStatus === 'automated' || automationStatus === 'partially_automated') && links.length === 0) {
        warnings.push({
            code: 'automated_without_link',
            message: `automationStatus is ${automationStatus} but the case has no automation link, so QC-Link cannot show, verify or count its automation. Nothing was changed; add the link with link_automation, or correct the status.`,
        });
    }
    if (automationStatus === 'not_automated' && links.length > 0) {
        warnings.push({
            code: 'link_on_not_automated',
            message: `automationStatus is not_automated but the case has ${links.length} automation link${links.length === 1 ? '' : 's'}. Nothing was changed; correct the status or remove the link with unlink_automation.`,
        });
    }
    for (const link of links) {
        if (link.verificationState !== 'stale') continue;
        const successor = link.supersededBy !== null ? `; superseded by ${link.supersededBy}` : '';
        warnings.push({
            code: 'stale_link',
            message: `The link to ${link.repo} / ${link.caseId} is stale (${link.staleReason ?? 'reason not given'}${successor}). Nothing was changed.`,
        });
    }
    return warnings;
};

export type Registered = { ok: true; slugs: string[] } | { ok: false; reason: string };

/**
 * The project's registered repository slugs, or why they could not be read. For the case writes, where a link
 * problem must never stop the case (T-4): this answers a value, it does not refuse. Read once per call (NFR-1).
 */
export const registeredSlugs = async (client: QcLinkClient, projectId: string): Promise<Registered> => {
    const loaded = await loadRepositories(client, projectId);
    if (loaded.ok) return { ok: true, slugs: loaded.slugs };
    const why = typeof loaded.output === 'string' ? loaded.output : loaded.output.text.split('\n').filter(Boolean).slice(1, 3).join(' ');
    return { ok: false, reason: `the project's registered automation repositories could not be read (${why.slice(0, 200)})` };
};

export interface LinkPlan {
    readonly inputs: readonly AutomationLinkInput[];
    readonly valid: AutomationLinkInput[];
    readonly rejected: LinkOutcome[];
}

/**
 * FR-6 / AC-6.3 — one case's links, planned against the registered list, before anything is written. Pure.
 * When the registered list could not be read, a link that passes the id rule is rejected with that reason
 * (the case is still written, T-4); a link off the id rule always reports the rule.
 */
export const planLinks = (inputs: readonly AutomationLinkInput[], registered: Registered, wide = false): LinkPlan => {
    if (registered.ok) {
        const checked = checkLinkInputs(inputs, registered.slugs, wide);
        return { inputs, ...checked };
    }
    const rejected: LinkOutcome[] = [];
    const rest: AutomationLinkInput[] = [];
    for (const input of inputs) {
        const idProblem = caseIdProblem(input.caseId, wide);
        if (idProblem !== undefined) rejected.push({ repo: input.repo, caseId: input.caseId, outcome: 'not_linked', reason: idProblem });
        else rest.push(input);
    }
    for (const input of rest) rejected.push({ repo: input.repo, caseId: input.caseId, outcome: 'not_linked', reason: registered.reason });
    return { inputs, valid: [], rejected };
};

/**
 * Apply a plan to one case: its valid links are ensured (QC-Link answers a repeat with a 409, so an existing case's
 * links are read once first — pass `[]` for a case this call just created), its rejected links are reported, and the
 * outcomes come back in the order the caller named them. Never throws, never removes (AC-6.4).
 */
export const applyLinks = async (
    client: QcLinkWriteClient,
    projectId: string,
    testCaseId: string,
    plan: LinkPlan,
    existing: readonly LinkView[] | undefined
): Promise<{ outcomes: LinkOutcome[]; links: LinkView[] }> => {
    let current: readonly LinkView[] = existing ?? [];
    let made: LinkOutcome[] = [];
    if (plan.valid.length > 0) {
        if (existing === undefined) {
            const read = await loadCaseLinks(client, projectId, testCaseId);
            if (read.ok) current = read.links;
            else {
                const why = typeof read.output === 'string' ? read.output : read.output.text.split('\n').filter(Boolean).slice(1, 3).join(' ');
                made = plan.valid.map((v) => ({ repo: v.repo, caseId: v.caseId, outcome: 'not_linked' as const, reason: `the case's existing links could not be read (${why.slice(0, 200)})` }));
            }
        }
        if (made.length === 0) {
            const done = await ensureLinks(client, projectId, testCaseId, plan.valid, current);
            made = done.outcomes;
            current = done.links;
        }
    }
    const byKey = new Map<string, LinkOutcome>();
    for (const o of [...plan.rejected, ...made]) byKey.set(`${o.repo}\u0001${o.caseId}`, o);
    const outcomes: LinkOutcome[] = [];
    const seen = new Set<string>();
    for (const input of plan.inputs) {
        const key = `${input.repo}\u0001${input.caseId}`;
        const outcome = byKey.get(key);
        if (outcome !== undefined && !seen.has(key)) {
            seen.add(key);
            outcomes.push(outcome);
        }
    }
    return { outcomes, links: [...current] };
};
