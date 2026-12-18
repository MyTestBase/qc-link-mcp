import { GENERIC_TOKEN_PAGE } from './token.js';

/**
 * Discovery — feature 124, FR-8 / TD-2 / TD-3.
 *
 * Reads `/.well-known/qc-link.json`, which QC-Link serves **unauthenticated**. Two rules follow from
 * that and are the point of this file:
 *
 * 1. **No `Authorization` header and no redirect following** (AC-8.8) — nothing secret goes to a
 *    place an unauthenticated document could name.
 * 2. **The origin requests go to is always the one the user configured** (TD-2). A discovered
 *    `apiUrl` contributes only its *path*; on a different origin it is a warning, never a destination.
 *    There is no code path where a value from this document becomes the host the bearer token is
 *    sent to. That also makes `qc-link-backend#610` (advertised `localhost`) harmless.
 */

export const STARTUP_TIMEOUT_MS = 10_000;
const DEFAULT_API_PATH = '/api/v1';

export interface Discovered {
    readonly name?: string | undefined;
    readonly id?: string | undefined;
    readonly apiUrl?: string | undefined;
    readonly tokenCreationUrl?: string | undefined;
    /** The QC-Link web app's address (feature 151): used only to print a link, never as a request destination. */
    readonly webUrl?: string | undefined;
}

export type DiscoveryOutcome =
    | { readonly described: true; readonly info: Discovered }
    | { readonly described: false; readonly note: string };

export const isLocalHost = (hostname: string): boolean =>
    ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname.toLowerCase());

const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Read QC-Link's self-description from an origin. Best effort: never throws, never fatal. */
export const discover = async (origin: string, timeoutMs: number = STARTUP_TIMEOUT_MS): Promise<DiscoveryOutcome> => {
    const url = `${origin}/.well-known/qc-link.json`;
    const missing = (why: string): DiscoveryOutcome => ({
        described: false,
        note: `QC-Link at ${origin} did not describe itself (${why}); using the configured address.`,
    });

    let response: Response;
    try {
        response = await fetch(url, {
            headers: { Accept: 'application/json' }, // deliberately no Authorization
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        return missing(error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'not reachable');
    }
    if (!response.ok) return missing(`status ${response.status}`);

    try {
        const body: unknown = await response.json();
        if (typeof body !== 'object' || body === null) return missing('unreadable answer');
        const record = body as Record<string, unknown>;
        const info: Discovered = {
            name: text(record.name),
            id: text(record.id),
            apiUrl: text(record.apiUrl),
            tokenCreationUrl: text(record.tokenCreationUrl),
            webUrl: text(record.webUrl),
        };
        if (!info.name && !info.id && !info.apiUrl && !info.tokenCreationUrl && !info.webUrl) return missing('no usable fields');
        return { described: true, info };
    } catch {
        return missing('unreadable answer');
    }
};

const parseHttp = (value: string | undefined): URL | undefined => {
    if (!value) return undefined;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : undefined;
    } catch {
        return undefined;
    }
};

export interface ResolvedAddress {
    /** The API root requests go to. Its origin is always the configured one. */
    readonly apiUrl: string;
    /** Warnings and notes for the startup report. */
    readonly notes: readonly string[];
}

/**
 * Decide the API root from configuration and what discovery said.
 *
 * `QC_LINK_API_URL`, when set, wins outright (TD-1). Otherwise the root is the origin of
 * `QC_LINK_URL` plus the discovered API *path* (or `/api/v1` when QC-Link did not say).
 */
export const resolveAddress = (
    configured: { readonly apiUrl?: string | undefined; readonly qcLinkUrl?: string | undefined },
    outcome: DiscoveryOutcome
): ResolvedAddress => {
    const notes: string[] = [];
    const info = outcome.described ? outcome.info : undefined;
    if (!outcome.described) notes.push(outcome.note);

    const origin = new URL(configured.apiUrl ?? configured.qcLinkUrl ?? '').origin;
    const advertised = parseHttp(info?.apiUrl);

    let apiUrl: string;
    if (configured.apiUrl) {
        apiUrl = configured.apiUrl;
    } else {
        const path = advertised ? advertised.pathname.replace(/\/+$/, '') : '';
        apiUrl = `${origin}${path || DEFAULT_API_PATH}`;
        if (!path) notes.push(`QC-Link did not advertise an API path; assuming ${DEFAULT_API_PATH}.`);
    }

    if (advertised && advertised.origin !== origin) {
        const localAdvert = isLocalHost(advertised.hostname) && !isLocalHost(new URL(origin).hostname);
        notes.push(
            localAdvert
                ? `warning: QC-Link advertises its API at ${advertised.origin}, a local address, while you reached it at ${origin} (known deployment gap, qc-link-backend#610). Requests keep going to ${origin}.`
                : `warning: QC-Link advertises its API at ${advertised.origin}, not ${origin}. Requests keep going to ${origin}, the address you configured.`
        );
    }
    return { apiUrl, notes };
};

/**
 * The token-creation page to name in a message: the discovered link when it is usable, else generic
 * wording. A link to a local host while the user's QC-Link is not local is a deployment mistake
 * (#610) and is not shown (AC-8.6).
 */
export const tokenPageFor = (info: Discovered | undefined, apiUrl: string): string => {
    const link = parseHttp(info?.tokenCreationUrl);
    if (!link) return GENERIC_TOKEN_PAGE;
    if (isLocalHost(link.hostname) && !isLocalHost(new URL(apiUrl).hostname)) return GENERIC_TOKEN_PAGE;
    return link.toString();
};

/**
 * The QC-Link web app's origin, to print a public link with (feature 151 FR-1 AC-1.4). It is read from what QC-Link
 * advertises and is never a destination for a request. A local address while the user's QC-Link is not local is a
 * deployment mistake (#610) and is dropped, so a link is never printed that the user's recipient could not open.
 */
export const webOriginFor = (info: Discovered | undefined, apiUrl: string): string | undefined => {
    const web = parseHttp(info?.webUrl);
    if (!web) return undefined;
    if (isLocalHost(web.hostname) && !isLocalHost(new URL(apiUrl).hostname)) return undefined;
    return web.origin;
};
