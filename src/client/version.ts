import { STARTUP_TIMEOUT_MS } from './discovery.js';
import { unavailable, type QcLinkFailure } from './errors.js';

/**
 * The startup version handshake — feature 106, FR-12.
 *
 * `BRD-INTEG-2` §7.1 chose self-hosting, and the consequence is that **version skew is the expected
 * state, not an exception**: there is no deployment to update, there are N laptops running whatever
 * their owner last installed. A client that silently misreads a changed response shape produces
 * wrong answers about test coverage, which is worse than refusing to start.
 *
 * So compatibility is established once, at launch, and the server refuses to serve tools when it
 * cannot establish it.
 */

/**
 * The QC-Link API contract **majors** this client can read.
 *
 * A major is listed here only once every tool has been audited against what that major broke. Add
 * one when this client has been checked against a new QC-Link major; remove one when this client
 * stops being able to read an older QC-Link — not merely because QC-Link moved on.
 *
 * - **1** — feature 106 was built against contract 1.0.
 * - **2** — QC-Link 2.0 (backend #286) changed four things, none of which this read-only client
 *   reads: a `VALIDATION_ERROR` entry no longer echoes the submitted `value` (#555 / PR #558 — the
 *   client reads only an error body's `message`); a Viewer's automation preview/trigger `POST` is now
 *   403 (#518 / PR #524 — there is no `post` in `QcLinkClient`); a refused GitHub App install
 *   callback is now a redirect (#533 — no tool calls it); an inactive account's sign-in is now 401
 *   (#517 / PR #522 — this client authenticates with a personal access token and never signs in).
 *   Every 1.x feature is present in 2.x.
 *
 * Kept in ascending order; the last entry is the newest contract this client was checked against.
 */
export const SUPPORTED_MAJORS: readonly number[] = [1, 2];

/** How the supported range reads in a message: `1.x or 2.x`. */
export const SUPPORTED_RANGE = SUPPORTED_MAJORS.map((major) => `${major}.x`).join(' or ');

/** A contract version split into numbers, or `undefined` when it is not `<major>.<minor>` (a trailing `.<patch>` is tolerated). */
export const parseContractVersion = (version: string): { major: number; minor: number } | undefined => {
    const match = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(version.trim());
    if (!match) return undefined;
    return { major: Number(match[1]), minor: Number(match[2]) };
};

/** Whether a contract version is one this client can read: a well-formed version on a supported major. */
export const isSupportedContract = (version: string): boolean => {
    const parsed = parseContractVersion(version);
    return parsed !== undefined && SUPPORTED_MAJORS.includes(parsed.major);
};

/**
 * Query capabilities this client uses **only** when QC-Link's contract is new enough to honour them.
 *
 * Every supported major is compatible (minor versions are additive), but "compatible" is not "capable":
 * a QC-Link on 1.0 accepts `search` on the requirement list and `statusCategory` on the issue list
 * and **silently ignores both**, returning the unfiltered list — which a tool would then present as
 * the matches. So each optional filter names the contract minor that introduced it, and a tool asks
 * before it sends one. Below that version the tool says plainly that this QC-Link cannot do it.
 *
 * Add an entry when a tool starts relying on something a newer contract minor added — never drop a
 * major from `SUPPORTED_MAJORS` for it, which would refuse to start against every older QC-Link.
 *
 * A feature introduced in `N.m` is present in every later major: QC-Link 2.0 (backend #286) removed
 * nothing these filters use, so a 2.x QC-Link honours both.
 */
export const CONTRACT_FEATURES = {
    /** `search` on the project requirement list — backend #496 (PR #504). */
    requirementSearch: '1.1',
    /** `statusCategory` on the issue list — backend #495 (PR #506). */
    issueStatusCategory: '1.2',
    /** `GET /users/me/tokens/current` and `/.well-known/qc-link.json` - feature 124 backend (#601). */
    tokenIntrospection: '2.5',
    /** `GET /projects/:projectId/test-cases/by-key/:key` - feature 125 backend. */
    testCaseByKey: '2.9',
    /** `hideDeprecated` on the test-case list - feature 127 backend. An older QC-Link ignores it. */
    testCaseHideDeprecated: '2.18',
    /** `excludeClosed` on the test-cycle list - backend 130 (contract 2.22). An older QC-Link ignores it. */
    cycleExcludeClosed: '2.22',
    /** `linked`/`unlinked`/`skipped` in the link routes' answers - backend 132. */
    caseLinkResults: '2.23',
    /** `customPropertiesPatch` on a case update - backend 132. */
    caseCustomPropertiesPatch: '2.23',
    /** `issues` on a case read and `testCaseId` on the issue list - backend 132. */
    caseIssues: '2.23',
    /** `sourceRepo`/`sourceId` on a case, and the list filters for them - backend 133. */
    caseSourceId: '2.24',
    /** `customProperty[<name>]` filter on the case list - backend 133. */
    caseCustomPropertyFilter: '2.24',
    /** `POST /projects/:pid/test-cases/sync` - backend 133. */
    caseSync: '2.24',
    /** `{sharedStepGroupId}` steps in a `POST /projects/:pid/test-cases/sync` case, compared as references - backend 135. */
    caseSyncSharedSteps: '2.25',
    /** The six provenance fields (`sourceDocumentPath`, `sourceArea`, …) on a case write, a sync case and a case read - backend 135. */
    caseProvenance: '2.25',
    /** `updatedSince` on the case list, and the documented `currentVersionNumber`/`updatedAt`/`updatedById` on its rows - backend 135. */
    caseListVersion: '2.25',
    /** `expectedVersionNumber` per sync case, answered `version_conflict` - backend 135. */
    caseSyncVersionGuard: '2.25',
    /** `changes {field: {from, to}}` on an `updated` sync row - backend 135. */
    caseSyncFieldDiff: '2.25',
    /** Automation case ids of capital area segments, a 2-4 digit number and an optional letter (`MC-AT-07`) - backend 137. */
    automationCaseIdShapes: '2.27',
    /** `hasSourceId` on the case list - backend 138. Lets the adoption pass read only the cases that need a source ID. */
    caseSourceIdMissingFilter: '2.28',
    /** `blocked` as a result value, with every result kept as its own attempt - feature 144 (backend contract 2.30). */
    resultBlocked: '2.30',
    /** Execution history reads: attempts of a case in a cycle, a case across cycles, one attempt's changes - feature 144 (2.31). */
    executionHistory: '2.31',
    /** Test plans: list and read, and `planId` on the cycle list - feature 144 (2.36). */
    testPlans: '2.36',
    /** `buildId` on the cycle list, and `planId`/`buildId` on a case's execution history - feature 144 (2.38). */
    buildFilters: '2.38',
    /** A plan's rollup, scope and units - feature 144 (2.40). */
    planRollup: '2.40',
    /** `GET /projects/:pid/milestones/:id/testing`, and `milestoneId` on the cycle list - feature 144 (2.42). */
    milestoneTesting: '2.42',
    /** Server-side filter and sort on the issue and requirement lists - feature 144 (2.47). */
    listServerFilters: '2.47',
    /** `POST /projects/:pid/test-cases/by-keys`: many case keys resolved in one request - feature 150 (backend contract 2.50). */
    testCaseKeysBatch: '2.50',
    /** Public cycle-report share links: create and list under `/projects/:pid/test-cycles/:cid/report-shares` - feature 151 (backend contract 2.51). */
    cycleReportShares: '2.51',
} as const;

export type ContractFeature = keyof typeof CONTRACT_FEATURES;

/** The newest contract minor any feature here depends on; what this client was built and tested against. */
export const NEWEST_USED_CONTRACT = '2.51';

/**
 * Whether a QC-Link reporting `serverVersion` honours `feature`.
 *
 * An unknown or unparseable version answers **no**: sending a filter that might be ignored is the
 * failure this exists to prevent, and saying "not supported" is recoverable where a wrong list is not.
 */
export const supportsFeature = (serverVersion: string | undefined, feature: ContractFeature): boolean => {
    if (serverVersion === undefined) return false;
    if (!isSupportedContract(serverVersion)) return false;
    const server = parseContractVersion(serverVersion);
    const needed = parseContractVersion(CONTRACT_FEATURES[feature]);
    if (!server || !needed) return false;
    // A later major carries every earlier major's features; on the same major the minor decides.
    return server.major > needed.major || (server.major === needed.major && server.minor >= needed.minor);
};

/** The features a QC-Link on `serverVersion` lacks, for the startup message. */
export const missingFeatures = (serverVersion: string | undefined): ContractFeature[] =>
    (Object.keys(CONTRACT_FEATURES) as ContractFeature[]).filter(
        (feature) => !FALLS_BACK.includes(feature) && !supportsFeature(serverVersion, feature)
    );

const FEATURE_LABELS: Record<ContractFeature, string> = {
    requirementSearch: 'requirement text search',
    issueStatusCategory: 'narrowing issues by status category (open only)',
    tokenIntrospection: 'reporting the token\'s permission and expiry',
    testCaseByKey: 'reading a test case by its key',
    testCaseHideDeprecated: 'leaving deprecated test cases out of a list',
    caseLinkResults: 'reading what a link call linked or skipped',
    caseCustomPropertiesPatch: 'patching custom values by name',
    caseIssues: 'reading a test case\'s issues from the case',
    caseSourceId: 'a test case\'s source repository and source ID',
    caseCustomPropertyFilter: 'filtering test cases by custom-field value',
    caseSync: 'syncing test cases in bulk by source ID',
    caseSyncSharedSteps: 'shared step references in a sync',
    caseProvenance: 'a test case\'s source document, area, surface, declared status, rationale and blocked-by',
    caseListVersion: 'a case list\'s version, last edit and updatedSince filter',
    cycleExcludeClosed: 'leaving closed test cycles out of the cycle list (excludeClosed)',
    caseSyncVersionGuard: 'refusing to overwrite a case edited since a named version (expectedVersionNumber)',
    caseSyncFieldDiff: 'old and new values in a sync preview',
    automationCaseIdShapes: 'automation case ids with a two-to-four-digit number or a letter suffix (such as MC-AT-07)',
    caseSourceIdMissingFilter: 'reading only the cases that have no source ID before a sync (hasSourceId)',
    testCaseKeysBatch: 'looking up many test cases by key in one request',
    cycleReportShares: 'public cycle-report share links',
    resultBlocked: 'recording a result as blocked',
    executionHistory: 'reading the history of a case\'s attempts',
    testPlans: 'test plans',
    buildFilters: 'narrowing cycles or history by build',
    planRollup: 'a test plan\'s rolled-up status, scope and units',
    milestoneTesting: 'what is being tested for a milestone',
    listServerFilters: 'filtering and sorting issues and requirements on the server',
};

/**
 * Capabilities that fall back to an older path instead of refusing (feature 134, TD-16). They are left out of
 * `missingFeatures`, so the startup message does not list them as unavailable; ask `supportsFeature` for them.
 */
const FALLS_BACK: readonly ContractFeature[] = [
    'caseLinkResults',
    'caseCustomPropertiesPatch',
    'caseIssues',
    'caseSourceId',
    'caseCustomPropertyFilter',
    'caseSync',
    'caseSyncSharedSteps',
    'caseProvenance',
    'caseListVersion',
    'cycleExcludeClosed',
    'caseSyncVersionGuard',
    'caseSyncFieldDiff',
    'automationCaseIdShapes',
    'caseSourceIdMissingFilter',
    // Feature 144: each refuses by name when used (a tool, an option or an input an older QC-Link lacks), so none is listed as unavailable at startup.
    'resultBlocked',
    'executionHistory',
    'testPlans',
    'buildFilters',
    'planRollup',
    'milestoneTesting',
    'listServerFilters',
    // Feature 150: used only when present; older QC-Link keeps the per-key lookup, so it is not listed as unavailable at startup.
    'testCaseKeysBatch',
    // Feature 151: both tools refuse by name below 2.51, so it is not listed as unavailable at startup.
    'cycleReportShares',
];

export const describeFeature = (feature: ContractFeature): string =>
    `${FEATURE_LABELS[feature]} needs QC-Link API contract ${CONTRACT_FEATURES[feature]} or newer`;

export interface VersionOutcome {
    readonly compatible: boolean;
    readonly serverVersion?: string;
    readonly message: string;
}

/**
 * Where the version endpoint lives.
 *
 * Deliberately derived from the **origin**, not from the API root. QC-Link mounts it at
 * `/api/version`, *outside* the versioned `/api/v1` prefix, because an endpoint whose purpose is to
 * be read before you know the version cannot sit behind a path that embeds one (backend spec TD-7).
 * Joining it relative to `/api/v1` would ask for `/api/v1/version`, which authenticates first and
 * returns 401 — making a version mismatch indistinguishable from a bad token, the exact confusion
 * this endpoint exists to prevent.
 */
export const versionUrlFor = (apiUrl: string): string => `${new URL(apiUrl).origin}/api/version`;

/**
 * Ask QC-Link which contract it speaks.
 *
 * Unauthenticated on purpose (backend TD-5): a client must be able to tell "I cannot read this
 * QC-Link" from "my credential is wrong" *before* it has a working credential — which is exactly the
 * moment a QA is setting one up.
 */
export const checkContractVersion = async (apiUrl: string): Promise<VersionOutcome> => {
    const url = versionUrlFor(apiUrl);

    let response: Response;
    try {
        // Unauthenticated, bounded and never redirected (124 AC-8.8, NFR-2).
        response = await fetch(url, {
            headers: { Accept: 'application/json' },
            redirect: 'manual',
            signal: AbortSignal.timeout(STARTUP_TIMEOUT_MS),
        });
    } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        return { compatible: false, message: unavailableMessage(apiUrl, reason) };
    }

    if (!response.ok) {
        // AC-12.3. An older QC-Link has no such endpoint, so 404 here means "too old to ask", which
        // is a different remedy from "wrong version" — upgrade QC-Link rather than this client.
        return {
            compatible: false,
            message: `QC-Link at ${apiUrl} did not report an API version (status ${response.status}). This client cannot establish whether it can read this QC-Link. Upgrade QC-Link to a version that serves /api/version.`,
        };
    }

    let serverVersion: string | undefined;
    try {
        const body = (await response.json()) as { data?: { apiVersion?: unknown } };
        if (typeof body?.data?.apiVersion === 'string') serverVersion = body.data.apiVersion;
    } catch {
        serverVersion = undefined;
    }

    if (!serverVersion) {
        return {
            compatible: false,
            message: `QC-Link at ${apiUrl} answered the version request but reported no version. This client cannot establish compatibility.`,
        };
    }

    // A supported major means this client can read the server: minor versions are additive by the
    // contract's own rule, so unknown fields are ignorable. An unsupported major is not — nor is a
    // version this client cannot even parse.
    if (!isSupportedContract(serverVersion)) {
        return {
            compatible: false,
            serverVersion,
            // AC-12.2 requires naming BOTH versions. "Incompatible" alone leaves the reader unable to
            // tell which side to change.
            message: `QC-Link speaks API contract ${serverVersion}; this client supports contract ${SUPPORTED_RANGE}. They are not compatible. Update qc-link-mcp, or point it at a QC-Link on contract ${SUPPORTED_RANGE}.`,
        };
    }

    // Compatible, but an older minor lacks filters some tools would otherwise send. Name them now, at
    // startup, so the limitation is visible before a tool reports it mid-conversation.
    // Introspection is reported by its own startup line, not as a missing tool filter.
    const missing = missingFeatures(serverVersion).filter((feature) => feature !== 'tokenIntrospection');
    const limits =
        missing.length === 0
            ? ''
            : ` Unavailable on this QC-Link: ${missing.map(describeFeature).join('; ')}. Those tools will say so rather than return an unfiltered list.`;

    return {
        compatible: true,
        serverVersion,
        message: `QC-Link at ${apiUrl} speaks API contract ${serverVersion}; this client supports contract ${SUPPORTED_RANGE} (filters built against ${NEWEST_USED_CONTRACT}).${limits}`,
    };
};

const unavailableMessage = (apiUrl: string, reason: string): string =>
    unavailable(apiUrl, reason).message;

export type { QcLinkFailure };
