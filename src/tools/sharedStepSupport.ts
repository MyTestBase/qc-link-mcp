import type { QcLinkClient } from '../client/QcLinkClient.js';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { invalidArguments, refusal, type ToolOutput } from './types.js';

/**
 * What the shared step tools and the case tools share (feature 135, Phase A): reading the group
 * library with every bound in one place (NFR-2), resolving a name or id to a group, naming the nearest
 * groups when there is no match, and expanding wanted references locally so "unchanged" can be decided
 * exactly (QC-Link returns a case's steps expanded, never as the reference that was stored).
 *
 * Every function here returns a refusal as an output, never an empty answer (hard rule 5).
 */

/** NFR-2: a group list shows at most this many groups, and says when it cut. */
export const GROUP_LIST_BOUND = 200;
/** The longest group name QC-Link's column holds (`varchar(255)`); checked here because QC-Link would answer 500. */
export const GROUP_NAME_MAX = 255;
/** How many cases an update or a refused delete lists. */
export const USAGE_PREVIEW = 10;
/** QC-Link's page cap for the usage read. */
export const USAGE_PAGE_SIZE = 100;
/** Nearest names offered when nothing matches. */
export const NEAREST_MAX = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string): boolean => UUID.test(value);

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export const groupsPath = (projectId: string): string => `/projects/${encodeURIComponent(projectId)}/shared-steps`;
export const groupPath = (projectId: string, id: string): string => `${groupsPath(projectId)}/${encodeURIComponent(id)}`;

export interface GroupSummary {
    readonly id: string;
    readonly name: string;
    readonly description: string | null;
    readonly stepCount: number;
    readonly usageCount: number;
}

export interface GroupStep {
    readonly action: string;
    readonly testData: string;
    readonly expectedResult: string;
}

export interface GroupDetail extends GroupSummary {
    readonly steps: readonly GroupStep[];
}

export const toGroupSummary = (raw: unknown): GroupSummary | undefined => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const id = str(r.id);
    const name = str(r.name);
    if (id === undefined || name === undefined) return undefined;
    return { id, name, description: str(r.description) ?? null, stepCount: num(r.stepCount) ?? 0, usageCount: num(r.usageCount) ?? 0 };
};

export interface GroupLibrary {
    /** Every group QC-Link returned (QC-Link has no bound of its own); name and id resolution use all of them. */
    readonly all: readonly GroupSummary[];
    readonly total: number;
    /** The first {@link GROUP_LIST_BOUND}, in QC-Link's order (by name). */
    readonly shown: readonly GroupSummary[];
    readonly truncated: boolean;
}

/** The project's group list — one request. QC-Link returns a bare array ordered by name. */
export const loadGroups = async (
    client: QcLinkClient,
    projectId: string
): Promise<{ ok: true; library: GroupLibrary } | { ok: false; output: ToolOutput; reason: string }> => {
    const answer = await client.get(groupsPath(projectId));
    if (!answer.ok) return { ok: false, output: refusal(answer.failure), reason: `${answer.failure.kind}: ${answer.failure.message}` };
    const all = unwrapCollection(answer.data).items.flatMap((row) => {
        const summary = toGroupSummary(row);
        return summary === undefined ? [] : [summary];
    });
    return {
        ok: true,
        library: { all, total: all.length, shown: all.slice(0, GROUP_LIST_BOUND), truncated: all.length > GROUP_LIST_BOUND },
    };
};

const distance = (a: string, b: string): number => {
    if (Math.abs(a.length - b.length) > 3) return 4;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            row[j] = Math.min((previous[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
        }
        previous = row;
    }
    return previous[b.length] ?? 4;
};

/**
 * Up to five names close to `wanted`: first a case-insensitive substring in either direction (the wanted text
 * is part of a group's name, or a group's name — at least three characters — is part of the wanted text, as
 * with "Log in as Owner v2"), then edit distance of three or less.
 */
export const nearestNames = (all: readonly GroupSummary[], wanted: string, max: number = NEAREST_MAX): string[] => {
    const w = wanted.trim().toLowerCase();
    if (w === '') return [];
    const related = (name: string): boolean => {
        const n = name.toLowerCase();
        return n.includes(w) || (n.length >= 3 && w.includes(n));
    };
    const sub = all.filter((g) => related(g.name)).map((g) => g.name);
    const rest = all
        .filter((g) => !related(g.name))
        .map((g) => ({ name: g.name, d: distance(w, g.name.toLowerCase()) }))
        .filter((x) => x.d <= 3)
        .sort((x, y) => x.d - y.d)
        .map((x) => x.name);
    return [...sub, ...rest].slice(0, max);
};

export const notFoundText = (ref: string, all: readonly GroupSummary[], byId: boolean): string => {
    const near = byId ? [] : nearestNames(all, ref);
    const head = byId ? `No live shared step group with id ${ref} in this project.` : `No live shared step group named "${ref}" in this project.`;
    return near.length > 0 ? `${head} Nearest: ${near.join(', ')}.` : head;
};

/**
 * A group by id or by exact name. A UUID-shaped value is tried as an id first, then as a name; anything
 * else is an exact, case-sensitive name (QC-Link's uniqueness is case-sensitive too).
 */
export const resolveGroupRef = (
    all: readonly GroupSummary[],
    ref: string
): { ok: true; group: GroupSummary } | { ok: false; output: ToolOutput } => {
    const byId = isUuid(ref) ? all.find((g) => g.id.toLowerCase() === ref.toLowerCase()) : undefined;
    const found = byId ?? all.find((g) => g.name === ref);
    if (found !== undefined) return { ok: true, group: found };
    return { ok: false, output: refusal({ kind: 'not_found', message: notFoundText(ref, all, false) }) };
};

/** One group with its steps in order. A 404 (absent, deleted, another project or company) is a `not_found` refusal. */
export const readGroup = async (
    client: QcLinkClient,
    projectId: string,
    id: string
): Promise<{ ok: true; group: GroupDetail } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(groupPath(projectId, id));
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    const raw = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
    const summary = toGroupSummary(raw);
    if (summary === undefined) return { ok: false, output: invalidArguments('QC-Link did not return the shared step group.') };
    const rows = Array.isArray(raw.steps) ? (raw.steps as unknown[]) : [];
    const steps = rows
        .map((row, index) => {
            const s = (row ?? {}) as Record<string, unknown>;
            return {
                ordinal: num(s.ordinal) ?? index + 1,
                step: { action: str(s.action) ?? '', testData: str(s.testData) ?? '', expectedResult: str(s.expectedResult) ?? '' },
            };
        })
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((x) => x.step);
    return { ok: true, group: { ...summary, steps } };
};

export interface UsageCase {
    readonly key: string | undefined;
    readonly title: string | undefined;
    readonly status: string | undefined;
}

export interface UsageRead {
    /** QC-Link's `count`: every live case using the group, whatever page was read. */
    readonly count: number;
    readonly cases: readonly UsageCase[];
}

/** One page of the cases that use a group, with QC-Link's own count (so a partial page is never presented as complete). */
export const readUsage = async (
    client: QcLinkClient,
    projectId: string,
    id: string,
    page: number = 1,
    limit: number = USAGE_PAGE_SIZE
): Promise<{ ok: true; usage: UsageRead } | { ok: false; output: ToolOutput }> => {
    const answer = await client.get(`${groupPath(projectId, id)}/usage`, { page, limit });
    if (!answer.ok) return { ok: false, output: refusal(answer.failure) };
    const raw = (unwrap<unknown>(answer.data) ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(raw.testCases) ? (raw.testCases as unknown[]) : [];
    const cases = rows.map((row) => {
        const c = (row ?? {}) as Record<string, unknown>;
        return { key: str(c.key), title: str(c.title), status: str(c.status) };
    });
    return { ok: true, usage: { count: num(raw.count) ?? cases.length, cases } };
};

// ---- references in a case's steps (FR-5) ----------------------------------------------------------

/** A step as a caller writes it: inline, or a reference by group name or id. */
export interface WantedStep {
    readonly sharedStep?: string | undefined;
    readonly action?: string | undefined;
    readonly testData?: string | undefined;
    readonly expectedResult?: string | undefined;
}

/** A step as QC-Link will hold it once expanded: the three texts and, for a group's step, the group id. */
export interface ExpandedStep {
    readonly action: string;
    readonly testData: string;
    readonly expectedResult: string;
    readonly sharedStepGroupId?: string;
}

/** What goes on the wire for one step: an inline step, or `{sharedStepGroupId}`. */
export type SentStep =
    | { readonly sharedStepGroupId: string }
    | { readonly action: string; readonly testData?: string | undefined; readonly expectedResult?: string | undefined };

export interface ReferenceMark {
    readonly position: number;
    readonly name: string;
    readonly id: string;
}

export const hasReferences = (steps: readonly WantedStep[]): boolean => steps.some((s) => s.sharedStep !== undefined);

/**
 * Resolve every `{sharedStep}` in a step list against one group list, before anything is written.
 * The first unresolved reference refuses the whole call, naming the step and the nearest groups.
 */
export const resolveReferences = (
    steps: readonly WantedStep[],
    all: readonly GroupSummary[]
): { ok: true; sent: SentStep[]; references: ReferenceMark[] } | { ok: false; output: ToolOutput } => {
    const sent: SentStep[] = [];
    const references: ReferenceMark[] = [];
    for (const [index, step] of steps.entries()) {
        if (step.sharedStep !== undefined && (step.action !== undefined || step.testData !== undefined || step.expectedResult !== undefined)) {
            return { ok: false, output: invalidArguments(`steps[${index}]: give either action (an inline step) or sharedStep (a shared step group), not both. Nothing was created or changed.`) };
        }
        if (step.sharedStep === undefined) {
            if (step.action === undefined) {
                return { ok: false, output: invalidArguments(`steps[${index}]: give either action (an inline step) or sharedStep (a shared step group). Nothing was created or changed.`) };
            }
            sent.push({
                action: step.action,
                ...(step.testData !== undefined ? { testData: step.testData } : {}),
                ...(step.expectedResult !== undefined ? { expectedResult: step.expectedResult } : {}),
            });
            continue;
        }
        const resolved = resolveGroupRef(all, step.sharedStep);
        if (!resolved.ok) {
            const near = nearestNames(all, step.sharedStep);
            return {
                ok: false,
                output: refusal({
                    kind: 'not_found',
                    message: `Shared step "${step.sharedStep}" does not exist in this project (steps[${index}]).${near.length > 0 ? ` Nearest: ${near.join(', ')}.` : ''} Nothing was created or changed.`,
                }),
            };
        }
        sent.push({ sharedStepGroupId: resolved.group.id });
        references.push({ position: index + 1, name: resolved.group.name, id: resolved.group.id });
    }
    return { ok: true, sent, references };
};

/**
 * The steps QC-Link will hold for a sent list: each reference replaced by its group's steps (one read per
 * distinct group), each marked with the group id. Groups cannot be empty, so this expansion is exact and
 * two adjacent references to one group read the same as they will once stored.
 */
export const expandSent = async (
    client: QcLinkClient,
    projectId: string,
    sent: readonly SentStep[]
): Promise<{ ok: true; steps: ExpandedStep[] } | { ok: false; output: ToolOutput }> => {
    const cache = new Map<string, GroupDetail>();
    const steps: ExpandedStep[] = [];
    for (const step of sent) {
        if ('sharedStepGroupId' in step) {
            let group = cache.get(step.sharedStepGroupId);
            if (group === undefined) {
                const read = await readGroup(client, projectId, step.sharedStepGroupId);
                if (!read.ok) return read;
                group = read.group;
                cache.set(step.sharedStepGroupId, group);
            }
            for (const s of group.steps) steps.push({ ...s, sharedStepGroupId: step.sharedStepGroupId });
        } else {
            steps.push({ action: step.action, testData: step.testData ?? '', expectedResult: step.expectedResult ?? '' });
        }
    }
    return { ok: true, steps };
};

/** `group id → name`, from a group list. */
export const namesById = (all: readonly GroupSummary[]): Map<string, string> => new Map(all.map((g) => [g.id, g.name]));
