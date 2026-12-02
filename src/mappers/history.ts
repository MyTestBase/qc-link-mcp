/**
 * Mappers for execution history, test plans and milestone testing — feature 144.
 *
 * Same rules as `entities.ts`: pure, defensive, keep what a model can use and drop the rest. Ids are
 * kept so a follow-up read works. **No token id, token value or hash is ever carried through**
 * (144 NFR-1): `recordedByTokenId` and a change entry's `tokenId` are dropped here on purpose.
 */

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const bool = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);
const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

const person = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value;
    const r = rec(value);
    const name = [str(r.firstName), str(r.lastName)].filter(Boolean).join(' ').trim();
    return str(r.name) ?? (name || undefined) ?? str(r.email);
};

const ref = (value: unknown, keys: readonly string[]): Record<string, unknown> | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const r = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of keys) if (r[key] !== undefined && r[key] !== null) out[key] = r[key];
    return Object.keys(out).length > 0 ? out : undefined;
};

const clean = (value: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));

/** One recorded attempt (contract 2.31): the execution plus whether it is the one that counts. */
export const toAttempt = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        id: str(r.id),
        result: str(r.status),
        executedAt: str(r.executedAt) ?? str(r.endTime),
        executedBy: str(r.executedByName) ?? person(r.executedBy),
        recordedVia: str(r.recordedVia),
        origin: str(r.origin),
        source: str(r.source),
        provenance: str(r.provenance),
        // `isCurrent` marks the current manual attempt; `counted` also covers the latest automated run.
        isCurrent: bool(r.isCurrent),
        counted: bool(r.counted),
        notes: str(r.message) ?? str(r.notes),
        cycle: ref(r.cycle, ['id', 'name', 'status']),
        configuration: ref(r.configuration, ['id', 'name', 'dimension']),
        removedAt: str(r.removedAt),
    });
};

/** One entry of an attempt's change history (contract 2.31); the token id is deliberately dropped. */
export const toChangeEntry = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        action: str(r.action),
        at: str(r.at),
        actor: person(r.actor),
        via: str(r.via),
        before: r.before ?? undefined,
        after: r.after ?? undefined,
    });
};

const headline = (raw: unknown): Record<string, unknown> | undefined => {
    const r = rec(raw);
    const keys = ['units', 'executed', 'notExecuted', 'passed', 'failed', 'skipped', 'blocked', 'completionPercentage'];
    const out: Record<string, unknown> = {};
    for (const key of keys) if (num(r[key]) !== undefined) out[key] = r[key];
    return Object.keys(out).length > 0 ? out : undefined;
};

/** One row of the plan list (contract 2.36). */
export const toPlanSummary = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        id: str(r.id),
        name: str(r.name),
        state: str(r.state),
        milestone: ref(r.milestone, ['id', 'title', 'state']) ?? (str(r.milestoneId) ? { id: str(r.milestoneId) } : undefined),
        cycleCount: num(r.cycleCount),
        openCycleCount: num(r.openCycleCount),
        buildCount: num(r.buildCount),
        scopeCount: num(r.scopeCount),
        lastActivityAt: str(r.lastActivityAt),
    });
};

const planCycle = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        id: str(r.id),
        name: str(r.name),
        status: str(r.status),
        iteration: num(r.iteration),
        build: ref(r.build, ['id', 'name', 'isOpen']),
        total: num(r.totalTestCases),
        passed: num(r.passedCount),
        failed: num(r.failedCount),
        skipped: num(r.skippedCount),
        blocked: num(r.blockedCount),
        notExecuted: num(r.notExecutedCount),
        completionPercentage: num(r.completionPercentage),
    });
};

/** One plan in full (contract 2.36): its criteria, cycles and builds. */
export const toPlanDetail = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        ...toPlanSummary(raw),
        description: str(r.description),
        entryCriteria: str(r.entryCriteria),
        exitCriteria: str(r.exitCriteria),
        retiredAt: str(r.retiredAt),
        cycles: Array.isArray(r.cycles) ? r.cycles.map(planCycle) : undefined,
        builds: Array.isArray(r.builds)
            ? r.builds.map((b) => ref(b, ['id', 'name', 'isOpen', 'isActive', 'releaseDate', 'closedOn', 'cycleIds']))
            : undefined,
    });
};

/** A plan's rollup (contract 2.40): each case counted once by its most recent result. Passed through whole minus nothing sensitive: it holds counts only. */
export const toRollup = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        rule: str(r.rule),
        computedAt: str(r.computedAt),
        headline: headline(r.headline),
        byConfiguration: r.byConfiguration,
        sources: r.sources,
        perCycle: Array.isArray(r.perCycle) ? r.perCycle : undefined,
        perBuild: Array.isArray(r.perBuild) ? r.perBuild : undefined,
        scope: r.scope ?? undefined,
    });
};

export const toScopeRow = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    const tc = rec(r.testCase);
    return clean({
        id: str(r.id),
        testCase: clean({ id: str(tc.id), key: str(tc.key), title: str(tc.title) }),
        configuration: ref(r.configuration, ['id', 'name', 'dimension']) ?? null,
        addedAt: str(r.addedAt),
    });
};

export const toUnitRow = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    const tc = rec(r.testCase);
    return clean({
        testCase: Object.keys(tc).length > 0 ? clean({ id: str(tc.id), key: str(tc.key), title: str(tc.title) }) : undefined,
        key: str(r.key),
        configuration: ref(r.configuration, ['id', 'name', 'dimension']) ?? undefined,
        verdict: str(r.verdict) ?? str(r.status),
        resultAt: str(r.resultAt),
        decidedBy: ref(r.decidedBy, ['cycleId', 'cycleName', 'buildId', 'buildName']),
        executor: ref(r.executor, ['name', 'matched']),
        source: str(r.source),
        inScope: bool(r.inScope),
    });
};

/** What is being tested for a milestone (contract 2.42). */
export const toMilestoneTesting = (raw: unknown): Record<string, unknown> => {
    const r = rec(raw);
    return clean({
        milestone: ref(r.milestone, ['id', 'title', 'state', 'dueOn']),
        rule: str(r.rule),
        plans: Array.isArray(r.plans)
            ? r.plans.map((p) => {
                  const pr = rec(p);
                  return clean({ id: str(pr.id), name: str(pr.name), state: str(pr.state), cycleCount: num(pr.cycleCount), headline: headline(pr.headline) });
              })
            : [],
        cycles: Array.isArray(r.cycles) ? r.cycles.map(planCycle).map((c, i) => ({ ...c, plan: ref(rec((r.cycles as unknown[])[i]).plan, ['id', 'name']) })) : [],
    });
};
