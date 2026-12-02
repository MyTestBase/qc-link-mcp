import { QcLinkClient } from './QcLinkClient.js';
import { requireWritePermission } from './writeGuard.js';
import type { QcLinkFailure, QcLinkResult } from './errors.js';

const SHARED_STEP_PATH = /^\/projects\/[A-Za-z0-9_-]{1,100}\/shared-steps\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Feature 136 FR-3 — one automation link of one case: `/projects/{id}/test-cases/{uuid}/automation-links/{uuid}`. */
const AUTOMATION_LINK_PATH = /^\/projects\/[A-Za-z0-9_-]{1,100}\/test-cases\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/automation-links\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * The client that can change QC-Link — feature 128, FR-1 / FR-6.
 *
 * **It exists only for a read-write token.** `QcLinkClient` stays read-only by construction (106
 * FR-14); this subclass is built by `start()` solely when startup introspection reported
 * `read_write`, and the read client and the escape hatch never see it. It offers `post`, `put` and one
 * deliberately narrow `delete`: it accepts only `/projects/{id}/shared-steps/{uuid}` and refuses every other
 * path locally, so the deletions this server has are a code boundary and not a convention: `delete_shared_step` (feature 135 FR-4, owner D-2;
 * 128 AC-6.4 as amended) and `unlink_automation` (feature 136 FR-3, owner D-1, 2026-11-11 — one automation link of one case, never a case,
 * repository or run). Nothing else can be deleted through it.
 *
 * Two rules live here rather than in each tool, so no tool can forget them:
 * - the write guard runs before a request is built (AC-1.3), so a read token is refused locally;
 * - **a write is sent once.** A 429 or a timeout is reported, never retried (TD-4, hard rule 6): a
 *   retried create can duplicate, and only the caller knows whether the request was idempotent.
 */
export class QcLinkWriteClient extends QcLinkClient {
    async post<T>(path: string, body: unknown): Promise<QcLinkResult<T>> {
        return this.send<T>('POST', path, body);
    }

    async put<T>(path: string, body: unknown): Promise<QcLinkResult<T>> {
        return this.send<T>('PUT', path, body);
    }

    /**
     * Delete one shared step group, or one automation link of one case. The allowlist is the whole point: any other path —
     * another entity, a collection, a traversal, a query string — is refused as `invalid_arguments` and **no request is sent**.
     * The write guard still runs first; the request is sent once and never retried.
     */
    async delete<T>(path: string): Promise<QcLinkResult<T>> {
        const guard = requireWritePermission(this.knownFacts, this.tokenPage);
        if (guard) return { ok: false, failure: guard };
        if (!SHARED_STEP_PATH.test(path) && !AUTOMATION_LINK_PATH.test(path)) {
            return {
                ok: false,
                failure: {
                    kind: 'invalid_arguments',
                    message: `This server deletes only one shared step group (/projects/{id}/shared-steps/{id}) or one automation link of one case (/projects/{id}/test-cases/{id}/automation-links/{id}) at a time; ${path.slice(0, 80)} is not allowed. Nothing was sent.`,
                },
            };
        }
        return this.send<T>('DELETE', path, undefined);
    }

    private async send<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body: unknown): Promise<QcLinkResult<T>> {
        const refused = requireWritePermission(this.knownFacts, this.tokenPage);
        if (refused) return { ok: false, failure: refused };

        let url: URL;
        try {
            url = this.resolve(path);
        } catch {
            return {
                ok: false,
                failure: {
                    kind: 'not_found',
                    message: `Not a valid QC-Link path: ${path}. Paths are relative to the QC-Link API root.`,
                },
            };
        }

        const outcome = await this.once<T>(url, method, body);
        if (outcome.kind === 'done') return withUnknownOutcome(outcome.result);
        return { ok: false, failure: outcome.failure };
    }
}

/**
 * A connection that failed mid-write does not say whether QC-Link applied it. Say so, so the caller
 * reads before repeating rather than assuming nothing happened.
 */
const withUnknownOutcome = <T>(result: QcLinkResult<T>): QcLinkResult<T> => {
    if (result.ok || result.failure.kind !== 'unavailable') return result;
    const failure: QcLinkFailure = {
        ...result.failure,
        message: `${result.failure.message} The request may or may not have been applied: read the entity back before repeating the write.`,
    };
    return { ok: false, failure };
};
