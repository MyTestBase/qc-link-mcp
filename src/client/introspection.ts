import { classifyFailure } from './errors.js';
import { STARTUP_TIMEOUT_MS } from './discovery.js';
import type { TokenFacts, TokenPermission } from './tokenFacts.js';

/**
 * Startup introspection — feature 124, FR-2 / TD-7 / TD-12.
 *
 * Asks QC-Link what the configured token *is*: `GET <api root>/users/me/tokens/current`. This is the
 * only startup request that carries the token, and it goes to the origin the user configured and
 * nowhere else; a redirect is not followed.
 *
 * Only called when QC-Link's contract is 2.5 or later (`supportsFeature(…, 'tokenIntrospection')`),
 * which keeps "too old to ask" distinct from "token rejected" — a pre-2.5 QC-Link would answer 401 or
 * 404 for an unknown route.
 */
export type IntrospectionOutcome =
    /** QC-Link described the token. */
    | { readonly kind: 'known'; readonly facts: TokenFacts }
    /** A definitive 401: the server refuses to start (TD-7). */
    | { readonly kind: 'rejected'; readonly message: string }
    /** QC-Link could not be asked (network failure): startup refuses, like the version handshake. */
    | { readonly kind: 'unreachable'; readonly message: string }
    /** A server error, another status or an unreadable body: start, with the facts unknown (AC-2.5). */
    | { readonly kind: 'unverified'; readonly reason: string };

const asText = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

const asDate = (value: unknown): Date | undefined => {
    if (typeof value !== 'string') return undefined;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const asPermission = (value: unknown): TokenPermission | undefined =>
    value === 'read' || value === 'read_write' ? value : undefined;

/**
 * Read the introspection body into facts, or `undefined` when it says neither permission nor expiry
 * (nothing usable). Tolerates an older shape (no `createdAt`) and an unwrapped body.
 */
export const parseTokenFacts = (body: unknown): TokenFacts | undefined => {
    if (typeof body !== 'object' || body === null) return undefined;
    const wrapper = body as Record<string, unknown>;
    const data = typeof wrapper.data === 'object' && wrapper.data !== null ? (wrapper.data as Record<string, unknown>) : wrapper;

    const owner = typeof data.owner === 'object' && data.owner !== null ? (data.owner as Record<string, unknown>) : {};
    const ownerName = [asText(owner.firstName), asText(owner.lastName)].filter(Boolean).join(' ') || undefined;

    const facts: TokenFacts = {
        tokenName: asText(data.name),
        permission: asPermission(data.permission),
        expiresAt: asDate(data.expiresAt),
        createdAt: asDate(data.createdAt),
        status: asText(data.status),
        isLegacy: typeof data.isLegacy === 'boolean' ? data.isLegacy : undefined,
        companyId: asText(data.companyId),
        companyName: asText(data.companyName),
        ownerName,
        ownerRole: asText(owner.role),
    };
    return facts.permission === undefined && facts.expiresAt === undefined ? undefined : facts;
};

export const introspectionUrlFor = (apiUrl: string): string => `${apiUrl.replace(/\/+$/, '')}/users/me/tokens/current`;

export const introspect = async (
    apiUrl: string,
    token: string,
    tokenPage: string,
    timeoutMs: number = STARTUP_TIMEOUT_MS
): Promise<IntrospectionOutcome> => {
    let response: Response;
    try {
        response = await fetch(introspectionUrlFor(apiUrl), {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        return {
            kind: 'unreachable',
            message: `Could not ask QC-Link at ${apiUrl} about the token: ${timedOut ? `no answer within ${Math.round(timeoutMs / 1000)} seconds` : 'connection failed'}. This is a connection problem, not an authentication problem.`,
        };
    }

    if (response.status === 401) {
        // No end date is known yet, so this never claims "expired" (FR-5 AC-5.2).
        return { kind: 'rejected', message: classifyFailure(401, undefined, { tokenPage }).message };
    }
    if (!response.ok) return { kind: 'unverified', reason: `QC-Link answered status ${response.status}` };

    try {
        const facts = parseTokenFacts(await response.json());
        return facts ? { kind: 'known', facts } : { kind: 'unverified', reason: 'QC-Link answered with a body this client cannot read' };
    } catch {
        return { kind: 'unverified', reason: 'QC-Link answered with a body this client cannot read' };
    }
};
