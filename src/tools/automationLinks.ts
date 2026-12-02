import { z } from 'zod';
import { unwrap } from '../mappers/entities.js';
import { locateCase } from './caseSupport.js';
import {
    caseIdProblem,
    checkLinkInputs,
    ensureLinks,
    loadCaseLinks,
    loadProjectLinks,
    loadRepositories,
    notOffered,
    statusWarnings,
    type LinkView,
} from './automationSupport.js';
import { defineTool, defineWriteTool, invalidArguments, refusal } from './types.js';

/** NFR-1 — a list reply never carries more than this many rows; the rest are counted. */
export const MAX_LINK_ROWS = 100;

const tally = (links: readonly LinkView[]): { total: number; valid: number; stale: number; unverified: number } => ({
    total: links.length,
    valid: links.filter((l) => l.verificationState === 'valid').length,
    stale: links.filter((l) => l.verificationState === 'stale').length,
    unverified: links.filter((l) => l.verificationState !== 'valid' && l.verificationState !== 'stale').length,
});

const notYetVerified = (unverified: number): string => (unverified > 0 ? ` ${unverified} not yet verified — "no stale links" does not mean verified; run verify_automation_links.` : '');

/**
 * FR-1 — a case's automation links, or every link in a project, as QC-Link holds them.
 *
 * Coverage and gaps are read through `qc_link_read` (owner decision D-2, 2026-11-11), so this is the only
 * new read tool and the read cap is 17, not 19 (106 AC-9.1 as amended by 136).
 */
export const listAutomationLinks = defineTool({
    name: 'list_automation_links',
    description:
        'List test automation links: the automation case ids (such as TC-PO-EXP-0015 in example-playwright) that test cases are linked to, with each link\'s verification state (valid, stale or unverified), stale reason, resolved document path and last-verified time. Give a case (testCaseId, key or sourceId) to see its links, plus warnings where its automationStatus and its links disagree (warnings only — nothing is changed); give only the project to list every link. At most 100 rows per reply; any more are counted. To verify links use verify_automation_links; to add or remove one, link_automation or unlink_automation. Project automation coverage and the cases with no automation are read with qc_link_read: /projects/<id>/automation/coverage and /projects/<id>/automation/gaps (the gaps accept page and limit in query — keep limit at 50 or less).',
    schema: z.object({
        projectId: z.string().min(1),
        testCaseId: z.string().min(1).optional().describe('A test case id; give only one of testCaseId, key or sourceId to see one case.'),
        key: z.string().trim().min(1).max(100).optional().describe('A test case key such as IFC-142.'),
        sourceId: z.string().trim().min(1).max(100).optional().describe('A test case source id such as TC-ACH-001.'),
    }),
    run: async (client, args) => {
        const named = [args.testCaseId, args.key, args.sourceId].filter((v) => v !== undefined).length;
        if (named > 1) return invalidArguments('Give at most one of testCaseId, key or sourceId to say which case; give none to list the whole project.');

        if (named === 0) {
            const loaded = await loadProjectLinks(client, args.projectId);
            if (!loaded.ok) return loaded.output;
            const counts = tally(loaded.links);
            const shown = loaded.links.slice(0, MAX_LINK_ROWS);
            return JSON.stringify(
                {
                    scope: 'project',
                    ...counts,
                    shown: shown.length,
                    ...(loaded.links.length > shown.length ? { remaining: loaded.links.length - shown.length } : {}),
                    ...(counts.total === 0 ? { note: 'This project has no automation links yet.' } : counts.unverified > 0 ? { note: `${counts.unverified} not yet verified — "no stale links" does not mean verified; run verify_automation_links.` } : {}),
                    links: shown,
                },
                null,
                2
            );
        }

        const located = await locateCase(client, args.projectId, { testCaseId: args.testCaseId, key: args.key, sourceId: args.sourceId });
        if (!located.ok) return located.output;
        const raw = located.raw;
        const loaded = await loadCaseLinks(client, args.projectId, String(raw.id));
        if (!loaded.ok) return loaded.output;
        const counts = tally(loaded.links);
        const status = typeof raw.automationStatus === 'string' ? raw.automationStatus : undefined;
        return JSON.stringify(
            {
                scope: 'case',
                case: { id: String(raw.id), key: String(raw.key ?? ''), title: String(raw.title ?? ''), automationStatus: status ?? 'not_automated' },
                ...counts,
                shown: loaded.links.length,
                ...(counts.total === 0 ? { note: `${String(raw.key ?? raw.id)} has no automation links.` } : counts.unverified > 0 ? { note: notYetVerified(counts.unverified).trim() } : {}),
                links: loaded.links,
                warnings: statusWarnings(status, loaded.links),
            },
            null,
            2
        );
    },
});

const caseSelectorFields = {
    testCaseId: z.string().min(1).optional().describe('The test case\'s id; give exactly one of testCaseId, key or sourceId.'),
    key: z.string().trim().min(1).max(100).optional().describe('The test case\'s key such as IFC-142.'),
    sourceId: z.string().trim().min(1).max(100).optional().describe('The test case\'s source id such as TC-ACH-001.'),
};

const selectorCount = (a: { testCaseId?: string | undefined; key?: string | undefined; sourceId?: string | undefined }): number =>
    [a.testCaseId, a.key, a.sourceId].filter((v) => v !== undefined).length;

/**
 * FR-2 — add one automation link to a case; asking again creates nothing.
 *
 * Everything that can be refused locally is refused before any request: exactly one case selector, the id
 * against the case id rule (AC-2.3; 137 widens it on contract 2.27), the slug against the project's registered repositories (AC-2.4).
 * The id is never repaired. QC-Link answers a repeated link with a 409, so "already linked" is a read of the
 * case's links first (AC-2.2). The case, its status and its other links are never touched (T-5).
 */
export const linkAutomation = defineWriteTool({
    name: 'link_automation',
    description:
        'CHANGES QC-LINK: link a test case to the automated test that covers it — a case id such as TC-PO-EXP-0015 in a registered automation repository such as example-playwright. The case is named by testCaseId, key or sourceId (exactly one). Asking again for the same link creates nothing and returns the existing one. The id must be TC-<AREA>-NNNN (uppercase area, exactly four digits) and the repository must already be registered in the project (done in the QC-Link Automation tab, not here); anything else is refused before anything is written. A new link is unverified until verify_automation_links runs. This never changes the case or its automationStatus (set that with update_test_case); if the status and the links disagree the answer carries a warning. To remove a link use unlink_automation.',
    schema: z.object({
        projectId: z.string().min(1),
        ...caseSelectorFields,
        repo: z.string().trim().min(1).max(100).describe('The registered automation repository\'s slug, such as example-playwright.'),
        caseId: z.string().trim().min(1).max(100).describe('The automation case id: TC-<AREA>-NNNN such as TC-PO-EXP-0015; on QC-Link API contract 2.27 or newer also a two-to-four-digit number and an optional letter, such as MC-AT-07.'),
    }),
    run: async (client, args) => {
        if (selectorCount(args) !== 1) return invalidArguments('Give exactly one of testCaseId, key or sourceId to say which case. Nothing was changed.');
        const wide = client.supports('automationCaseIdShapes');
        const idProblem = caseIdProblem(args.caseId, wide);
        if (idProblem !== undefined) return invalidArguments(`${idProblem} Nothing was changed.`);

        const registered = await loadRepositories(client, args.projectId);
        if (!registered.ok) return registered.output;
        const checked = checkLinkInputs([{ repo: args.repo, caseId: args.caseId }], registered.slugs, wide);
        if (checked.valid.length === 0) return invalidArguments(`${checked.rejected[0]?.reason ?? 'The link was not accepted.'} Nothing was changed.`);

        const located = await locateCase(client, args.projectId, { testCaseId: args.testCaseId, key: args.key, sourceId: args.sourceId });
        if (!located.ok) return located.output;
        const raw = located.raw;
        const existing = await loadCaseLinks(client, args.projectId, String(raw.id));
        if (!existing.ok) return existing.output;

        const done = await ensureLinks(client, args.projectId, String(raw.id), checked.valid, existing.links);
        const outcome = done.outcomes[0];
        if (outcome === undefined || outcome.outcome === 'not_linked') {
            const failure = outcome?.failure ?? { kind: 'invalid_request', message: 'The link was not made.' };
            return refusal({ kind: failure.kind, message: `${failure.message} Nothing was changed.` });
        }
        const made = done.links.find((l) => l.repo === args.repo && l.caseId === args.caseId);
        const status = typeof raw.automationStatus === 'string' ? raw.automationStatus : undefined;
        return JSON.stringify(
            {
                linked: outcome.outcome === 'linked',
                alreadyLinked: outcome.outcome === 'unchanged',
                link: made,
                case: { id: String(raw.id), key: String(raw.key ?? ''), title: String(raw.title ?? '') },
                warnings: statusWarnings(status, done.links),
                ...(outcome.outcome === 'linked' ? { next: 'The link is unverified until verify_automation_links runs. The case and its automationStatus were not changed.' } : {}),
            },
            null,
            2
        );
    },
});

/**
 * FR-3 — remove exactly one automation link (owner decision D-1, 2026-11-11: the second narrow exception to
 * "nothing deletes", after `delete_shared_step`). The write client's `delete` accepts only this one path shape, so
 * it can never reach a case, a repository or a run. The case's status is not touched; if the links that remain and
 * the status now disagree, the answer warns and only warns (T-5).
 */
export const unlinkAutomation = defineWriteTool({
    name: 'unlink_automation',
    description:
        'CHANGES QC-LINK: remove ONE automation link from a test case — the link to a case id such as TC-PO-EXP-0015 in a repository such as example-playwright. The case is named by testCaseId, key or sourceId (exactly one). One link per call; there is no bulk form and it never removes a test case, a repository or a run. A link that is not there removes nothing and is reported as such. It does not change the case or its automationStatus; if the links that remain and the status now disagree the answer warns. A QC-Link Tester or above may do this. To add a link use link_automation.',
    schema: z.object({
        projectId: z.string().min(1),
        ...caseSelectorFields,
        repo: z.string().trim().min(1).max(100).describe('The automation repository\'s slug, such as example-playwright.'),
        caseId: z.string().trim().min(1).max(100).describe('The automation case id of the link to remove, such as TC-PO-EXP-0015.'),
    }),
    run: async (client, args) => {
        if (selectorCount(args) !== 1) return invalidArguments('Give exactly one of testCaseId, key or sourceId to say which case. Nothing was changed.');
        const located = await locateCase(client, args.projectId, { testCaseId: args.testCaseId, key: args.key, sourceId: args.sourceId });
        if (!located.ok) return located.output;
        const raw = located.raw;
        const caseId = String(raw.id);
        const existing = await loadCaseLinks(client, args.projectId, caseId);
        if (!existing.ok) return existing.output;
        const caseView = { id: caseId, key: String(raw.key ?? ''), title: String(raw.title ?? '') };

        const target = existing.links.find((l) => l.repo === args.repo && l.caseId === args.caseId);
        if (target === undefined) {
            return JSON.stringify(
                {
                    unlinked: false,
                    noSuchLink: true,
                    case: caseView,
                    remainingLinks: existing.links.length,
                    note: `${caseView.key || caseView.id} has no link to ${args.repo} / ${args.caseId}, so nothing was removed.`,
                },
                null,
                2
            );
        }
        const removed = await client.delete(`/projects/${args.projectId}/test-cases/${caseId}/automation-links/${target.id}`);
        if (!removed.ok) return refusal({ ...removed.failure, message: `${removed.failure.message} Nothing was changed.` });

        const remaining = existing.links.filter((l) => l.id !== target.id);
        const status = typeof raw.automationStatus === 'string' ? raw.automationStatus : undefined;
        return JSON.stringify(
            {
                unlinked: true,
                link: target,
                case: caseView,
                remainingLinks: remaining.length,
                warnings: statusWarnings(status, remaining),
                next: 'Only the link was removed. The case and its automationStatus were not changed.',
            },
            null,
            2
        );
    },
});

/** AC-5.5 — stale links are listed by case key and automation id, at most this many, the rest counted. */
export const MAX_STALE_LISTED = 20;

/**
 * FR-5 — ask QC-Link to re-check the project's links against the automation repositories.
 *
 * A write tool because QC-Link records each link's state (T-6): a read token cannot call it. The figures are QC-Link's
 * own, unaltered. A repository QC-Link could not read is reported as not checked with its reason, and QC-Link
 * guarantees it changed no link state for it (backend 112 AC-3.6) — the answer says so rather than implying it is verified.
 */
export const verifyAutomationLinks = defineWriteTool({
    name: 'verify_automation_links',
    description:
        'CHANGES QC-LINK: ask QC-Link to re-check every automation link in the project against the automation repository\'s case list, which updates each link\'s verification state (valid, or stale when its case id is gone or superseded). Needs a read-write token and a QC-Link Tester or above. It reports how many links were checked, how many are valid and stale, and any repository QC-Link could not read (no access token or GitHub App on it) with the reason — those links are not checked and keep their state. It then lists the stale links by case key and automation id (at most 20, the rest counted). Use list_automation_links to read links without re-checking them.',
    schema: z.object({
        projectId: z.string().min(1),
    }),
    run: async (client, args) => {
        const ran = await client.post(`/projects/${args.projectId}/automation/links/verify`, {});
        if (!ran.ok) {
            const shown = notOffered(ran.failure);
            if (typeof shown !== 'string' && shown.reason === 'unsupported') return shown;
            return refusal({ ...ran.failure, message: `${ran.failure.message} Nothing was changed.` });
        }
        const o = (unwrap<unknown>(ran.data) ?? {}) as Record<string, unknown>;
        const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
        const failures = (Array.isArray(o.failures) ? o.failures : []).map((f) => {
            const row = (f ?? {}) as Record<string, unknown>;
            return { repo: String(row.slug ?? ''), reason: String(row.reason ?? '') };
        });
        const notChecked = num(o.skipped);
        const stale = num(o.stale);

        // The stale links, by case key: one read of the project's links, then one lookup per case shown.
        let staleLinks: Array<Record<string, unknown>> = [];
        let staleRemaining = 0;
        let listFailed = false;
        if (stale > 0) {
            const all = await loadProjectLinks(client, args.projectId);
            if (!all.ok) {
                listFailed = true;
            } else {
                const staleAll = all.links.filter((l) => l.verificationState === 'stale');
                const shown = staleAll.slice(0, MAX_STALE_LISTED);
                staleRemaining = staleAll.length - shown.length;
                staleLinks = [];
                for (const l of shown) {
                    const found = await client.get(`/projects/${args.projectId}/test-cases/${l.testCaseId}`);
                    const key = found.ok ? ((unwrap<unknown>(found.data) ?? {}) as Record<string, unknown>).key : undefined;
                    staleLinks.push({
                        ...(typeof key === 'string' ? { caseKey: key } : {}),
                        testCaseId: l.testCaseId,
                        repo: l.repo,
                        caseId: l.caseId,
                        staleReason: l.staleReason,
                        supersededBy: l.supersededBy,
                    });
                }
            }
        }

        const notes: string[] = [];
        if (failures.length > 0 || notChecked > 0) {
            notes.push(`${notChecked} link${notChecked === 1 ? ' was' : 's were'} not checked because ${failures.map((f) => f.repo).join(', ') || 'a repository'} could not be read; no link state was changed for ${notChecked === 1 ? 'it' : 'them'}. Fix the access in the QC-Link Automation tab (set the repository's access token), then run this again.`);
        } else {
            notes.push('Every link was checked; link states are up to date.');
        }
        if (listFailed) notes.push('The stale links could not be read afterwards; use list_automation_links.');
        return JSON.stringify(
            {
                verified: true,
                repositoriesRead: num(o.repositoriesRead),
                linksChecked: num(o.linksChecked),
                valid: num(o.valid),
                stale,
                notChecked,
                failures,
                ...(typeof o.verifiedAt === 'string' ? { verifiedAt: o.verifiedAt } : {}),
                staleLinks,
                ...(staleRemaining > 0 ? { staleRemaining } : {}),
                note: notes.join(' '),
            },
            null,
            2
        );
    },
});
