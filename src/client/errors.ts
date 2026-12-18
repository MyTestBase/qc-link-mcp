/**
 * The refusal taxonomy — feature 106, FR-2.
 *
 * **This file is the feature's safety property**, and it is worth understanding before changing
 * anything in it.
 *
 * The repo's hard rule 5 says never mask a refusal. The failure it guards against is a tool that
 * catches an error and returns an empty collection: the model above then reads "there is nothing
 * there" instead of "you may not see this", and confidently tells a QA their project has no test
 * cases. A wrong answer delivered with confidence is worse than an error.
 *
 * Rather than rely on every tool remembering, a refusal is given a **shape that is not a
 * collection**. `QcLinkResult` is a discriminated union: a caller cannot reach `.data` on a failure,
 * so no tool can return a refusal's "contents" as an empty list. The rule is enforced by the type
 * checker instead of by discipline.
 */

import { formatEnd, type TokenFacts } from './tokenFacts.js';
import { GENERIC_TOKEN_PAGE } from './token.js';

/** Why a request did not succeed. The classes a caller can act on differently. */
export type FailureKind =
    | 'unauthenticated' // 401 — the token is wrong, revoked, or its owner deactivated
    | 'refused' // 403 — authenticated, but this user may not (or a token may not manage tokens)
    | 'token_read_only' // 403 TOKEN_READ_ONLY, or the client-side write guard (feature 124)
    | 'not_found' // 404 — no such thing, or not visible to this user (QC-Link does not say which)
    | 'conflict' // 409 — e.g. a workspace the token may not act in, or a stale edit
    | 'invalid_request' // 400/422 — QC-Link did not accept what was sent (feature 128: writes)
    | 'invalid_arguments' // refused locally, before any request: the call itself was not allowed (feature 135: delete allowlist)
    | 'redirected' // 3xx — QC-Link pointed elsewhere; the client does not follow it with the token
    | 'rate_limited' // 429 — too many requests for this token's owner
    | 'server_error' // 5xx
    | 'unavailable' // QC-Link could not be reached at all
    | 'malformed_response'; // reached it, could not read what came back

export interface QcLinkFailure {
    readonly kind: FailureKind;
    /** Written for the model that will read it: what happened, and what to do about it. */
    readonly message: string;
    /** Absent when the request never reached QC-Link. */
    readonly status?: number;
    /** QC-Link's own error code, kept only where a tool acts on it (feature 134: `SOURCE_ID_EXISTS`; feature 135: `SHARED_STEP_IN_USE`). */
    readonly code?: string;
}

/**
 * Success or failure, and never both.
 *
 * The absence of `data` on the failure branch is the entire point — see the file comment.
 */
export type QcLinkResult<T> =
    | { readonly ok: true; readonly data: T }
    | { readonly ok: false; readonly failure: QcLinkFailure };

export const isFailure = <T>(
    result: QcLinkResult<T>
): result is { ok: false; failure: QcLinkFailure } => !result.ok;

/**
 * The messages deliberately say what the *user* should do, not what the API returned. "You may not
 * have access" is actionable; "403 Forbidden" invites the model to retry, which hard rule 6 forbids.
 */
export interface FailureContext {
    /** The `code` QC-Link put in the error body, e.g. `TOKEN_READ_ONLY`. */
    readonly code?: string | undefined;
    /** `activeCompanyId` from a `WORKSPACE_MISMATCH` body. */
    readonly activeCompanyId?: string | undefined;
    /** QC-Link's per-field validation messages, joined, when it sent any. */
    readonly fieldErrors?: string | undefined;
    /** Seconds a 429 asks us to wait. */
    readonly retryAfterSeconds?: number | undefined;
    /** How many automation runs QC-Link counted when it refused to close a cycle (`context.runningBatches`). */
    readonly runningBatches?: number | undefined;
    /** What the server learned about its token at startup. */
    readonly facts?: TokenFacts | undefined;
    /** The clock, injectable so "expired" is a pure function of its inputs. */
    readonly now?: Date | undefined;
    /** The token-creation page to name; generic wording when omitted. */
    readonly tokenPage?: string | undefined;
}

/**
 * Turn an HTTP status into a failure a model can act on.
 *
 * Feature 124 adds a context so token-specific answers say what they are (FR-5, FR-6) — and, above
 * all, so a 401 claims only what is known. QC-Link answers expired, revoked, unknown and
 * deactivated-owner tokens with one identical 401 (`124-backend` TD-6): "expired" is said **only**
 * when the end date the server learned at startup has passed.
 */
export const classifyFailure = (status: number, detail?: string, context: FailureContext = {}): QcLinkFailure => {
    const suffix = detail ? ` (${detail})` : '';
    const page = context.tokenPage ?? GENERIC_TOKEN_PAGE;
    const now = context.now ?? new Date();
    const ended = context.facts?.expiresAt;

    if (status >= 300 && status < 400) {
        return {
            kind: 'redirected',
            status,
            message: `QC-Link answered with a redirect (status ${status}) instead of data. This path is not a read endpoint — it is a browser flow such as a sign-in or install callback. The redirect was not followed, so your access token went nowhere else. This is not an empty result.${suffix}`,
        };
    }
    if (status === 401) {
        // QC-Link's own 401 text is not appended: it names a cause ("expired") the server cannot know.
        if (ended && ended.getTime() <= now.getTime()) {
            return {
                kind: 'unauthenticated',
                status,
                message: `The configured QC-Link token expired on ${formatEnd(ended)} (the end date QC-Link reported for it). Create a new token at ${page}, update QC_LINK_TOKEN and restart qc-link-mcp.`,
            };
        }
        return {
            kind: 'unauthenticated',
            status,
            message: `QC-Link rejected the configured token and does not say why — it answers the same way whether the token ended, was withdrawn, never existed or its owner was deactivated. Check the token at ${page}; if needed create a new one, update QC_LINK_TOKEN and restart qc-link-mcp.`,
        };
    }
    if (status === 403 && context.code === 'TOKEN_READ_ONLY') {
        return { kind: 'token_read_only', status, message: readOnlyMessage(page) };
    }
    if (status === 403 && context.code === 'TOKEN_CANNOT_MANAGE_TOKENS') {
        return {
            kind: 'refused',
            status,
            message: `A personal access token cannot create, list, rotate or revoke tokens. Do this in the QC-Link web app at ${page}. This is a refusal, not an empty result.`,
        };
    }
    if (status === 403 && context.code === 'PUBLIC_REPORTS_DISABLED') {
        // Feature 151 FR-2 AC-2.1: only a Company Admin can turn this on; this server never does.
        return {
            kind: 'refused',
            status,
            code: 'PUBLIC_REPORTS_DISABLED',
            message: `Public cycle reports are turned off for this company [PUBLIC_REPORTS_DISABLED]. A Company Admin must turn them on in QC-Link settings; this server cannot change that setting. No link was created.`,
        };
    }
    if (status === 403) {
        return {
            kind: 'refused',
            status,
            message: `QC-Link refused this request: the account this token belongs to does not have access to it. This is a permission result, not an empty one — do not report it as "nothing found".${suffix}`,
        };
    }
    if (status === 404) {
        return {
            kind: 'not_found',
            status,
            message: `QC-Link has no such item visible to this account. It may not exist, or it may belong to another company — QC-Link deliberately does not distinguish the two.${suffix}`,
        };
    }
    if (status === 409 && context.code === 'WORKSPACE_MISMATCH') {
        const company = context.facts?.companyName ?? context.activeCompanyId ?? 'one company';
        return {
            kind: 'conflict',
            status,
            message: `This token acts only in one company (${company}) and this request is for another. Create a token for the other company at ${page}, and use it instead.`,
        };
    }
    if (status === 409 && context.code === 'SOURCE_ID_EXISTS') {
        return {
            kind: 'conflict',
            status,
            code: 'SOURCE_ID_EXISTS',
            message: `QC-Link already holds a test case with this source ID in this repository [SOURCE_ID_EXISTS]${suffix}. Nothing was saved.`,
        };
    }
    if (status === 409 && context.code === 'CYCLE_AUTOMATION_IN_PROGRESS') {
        // Feature 129 FR-9 AC-9.1: QC-Link's own sentence is kept; the count is added when it sent one.
        const running = context.runningBatches !== undefined ? ` QC-Link counts ${context.runningBatches} automation run${context.runningBatches === 1 ? '' : 's'} still going.` : '';
        return {
            kind: 'conflict',
            status,
            code: 'CYCLE_AUTOMATION_IN_PROGRESS',
            message: `QC-Link refused to close this test cycle because automation is still running for it [CYCLE_AUTOMATION_IN_PROGRESS]${suffix}.${running} Nothing was changed. Wait for the runs to finish in QC-Link, then close the cycle again.`,
        };
    }
    if (status === 409 && context.code === 'CYCLE_CLOSED') {
        // AC-9.2: a closed cycle never changes again; the way on is a copy.
        return {
            kind: 'conflict',
            status,
            code: 'CYCLE_CLOSED',
            message: `This test cycle is closed, so it can no longer change [CYCLE_CLOSED]${suffix}. Nothing was changed. To keep working, make a copy with duplicate_test_cycle and use the copy.`,
        };
    }
    if (status === 409 && context.code === 'SHARED_STEP_IN_USE') {
        // Feature 135 FR-4: QC-Link's own sentence names how many cases use the group; it is kept verbatim.
        return {
            kind: 'conflict',
            status,
            code: 'SHARED_STEP_IN_USE',
            message: `QC-Link refused to delete this shared step group because test cases still use it [SHARED_STEP_IN_USE]${suffix}. Nothing was deleted.`,
        };
    }
    if (status === 409 && context.code === 'SHARE_LIMIT_REACHED') {
        // Feature 151 FR-2 AC-2.2: 20 active links per cycle. Revoking is done in the web app.
        return {
            kind: 'conflict',
            status,
            code: 'SHARE_LIMIT_REACHED',
            message: `This cycle already has the most active public links QC-Link allows (20) [SHARE_LIMIT_REACHED]${suffix}. No link was created. Revoke one in the QC-Link web app, or wait for one to expire.`,
        };
    }
    if (status === 409) {
        return {
            kind: 'conflict',
            status,
            message: `QC-Link refused this request as a conflict. A personal access token acts only in its owner's own workspace.${suffix}`,
        };
    }
    if (status === 429) {
        return {
            kind: 'rate_limited',
            status,
            message:
                context.retryAfterSeconds === undefined
                    ? `QC-Link is rate limiting this token's owner. Wait before asking again.${suffix}`
                    : `QC-Link is rate limiting this token's owner. Wait about ${Math.ceil(context.retryAfterSeconds)} seconds before asking again.${suffix}`,
        };
    }
    if (status === 400 || status === 422) {
        const code = context.code ? ` [${context.code}]` : '';
        const fields = context.fieldErrors ? ` Fields: ${context.fieldErrors}.` : '';
        return {
            kind: 'invalid_request',
            status,
            message: `QC-Link did not accept this request${code}${suffix}.${fields} Nothing was changed by it. Correct the input; do not send it again unchanged.`,
        };
    }
    if (status >= 500) {
        return {
            kind: 'server_error',
            status,
            message: `QC-Link returned a server error. This is not a result about your data — try again later.${suffix}`,
        };
    }
    return {
        kind: 'server_error',
        status,
        message: `QC-Link returned an unexpected status ${status}.${suffix}`,
    };
};

export const readOnlyMessage = (page: string): string =>
    `This token's permission is "read", so QC-Link will not let it change anything. Create a read-write token at ${page} and use that to write. This is a refusal, not an empty result.`;

export const unavailable = (address: string, reason: string): QcLinkFailure => ({
    kind: 'unavailable',
    message: `Could not reach QC-Link at ${address}: ${reason}. Check QC_LINK_API_URL and that QC-Link is running. This is a connection problem, not an authentication problem.`,
});

export const malformedResponse = (what: string): QcLinkFailure => ({
    kind: 'malformed_response',
    message: `QC-Link's response could not be read as ${what}. The server may be a version this client does not understand.`,
});
