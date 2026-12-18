import type { ClientConfig } from '../config.js';
import { supportsFeature, type ContractFeature } from './version.js';
import { UNKNOWN_FACTS, type TokenFacts } from './tokenFacts.js';
import {
    classifyFailure,
    malformedResponse,
    unavailable,
    type QcLinkFailure,
    type QcLinkResult,
} from './errors.js';

/** At most this many retries of a rate-limited read (FR-7, TD-8). */
export const MAX_RATE_LIMIT_RETRIES = 2;
/** No single wait longer than this; a longer demand is reported, not waited (TD-8). */
export const MAX_WAIT_SECONDS = 30;
const DEFAULT_WAIT_SECONDS = 5;

/**
 * Read a `Retry-After` header: whole seconds or an HTTP date. A malformed or negative value is
 * treated as absent (AC-7.6). Returns seconds.
 */
export const parseRetryAfter = (header: string | null, now: Date = new Date()): number | undefined => {
    if (header === null) return undefined;
    const value = header.trim();
    if (/^[0-9]+$/.test(value)) return Number(value);
    if (!/[a-z]/i.test(value)) return undefined;
    const when = Date.parse(value);
    if (Number.isNaN(when)) return undefined;
    return Math.max(0, Math.ceil((when - now.getTime()) / 1000));
};

/** QC-Link's `errors` array, as one line a model can read: `field: message; field: message`. */
export const describeFieldErrors = (errors: unknown[]): string | undefined => {
    const parts = errors
        .map((entry) => {
            if (typeof entry === 'string') return entry;
            if (!entry || typeof entry !== 'object') return undefined;
            const record = entry as Record<string, unknown>;
            const field = [record.path, record.param, record.field].find((v): v is string => typeof v === 'string');
            const message = [record.msg, record.message].find((v): v is string => typeof v === 'string');
            return message ? (field ? `${field}: ${message}` : message) : undefined;
        })
        .filter((part): part is string => part !== undefined);
    return parts.length === 0 ? undefined : parts.join('; ').slice(0, 600);
};

export interface ClientOptions {
    /** What the server learned about its token at startup (feature 124). */
    readonly facts?: TokenFacts | undefined;
    /** The token-creation page to name in messages. */
    readonly tokenPage?: string | undefined;
    /** The QC-Link web app's origin, for printing a link (feature 151). Never requested. */
    readonly webOrigin?: string | undefined;
    /** Injectable for tests so retries take milliseconds and the exact delay can be asserted. */
    readonly sleep?: ((milliseconds: number) => Promise<void>) | undefined;
    readonly now?: (() => Date) | undefined;
}

/**
 * The HTTP client — feature 106, FR-2.
 *
 * **This layer knows nothing about MCP.** It speaks HTTP to QC-Link and returns typed results; a
 * client that imports the MCP SDK has crossed a boundary (CLAUDE.md).
 *
 * Everything goes through one `get()`, which is the only place a refusal becomes a failure. Adding a
 * second path to QC-Link that classifies its own errors would reopen exactly the hole the taxonomy
 * closes.
 *
 * **There is no `post`, `put`, `patch` or `delete` here, and that is a feature, not an omission.**
 * The read surface cannot issue a state-changing request because this class has no method that
 * could (spec FR-14). Adding one would need a deliberate edit, which is what FC-MCP-37 asserts
 * against the tool registry.
 */
export class QcLinkClient {
    protected readonly apiUrl: string;
    private readonly token: string;
    private readonly serverContract: string | undefined;
    protected readonly knownFacts: TokenFacts;
    protected readonly tokenPage: string | undefined;
    /** Where the QC-Link web app lives, when QC-Link said (feature 151). Used only to print a link. */
    readonly webOrigin: string | undefined;
    private readonly sleep: (milliseconds: number) => Promise<void>;
    private readonly now: () => Date;

    /**
     * @param contractVersion The API contract version QC-Link reported at the startup handshake
     *                        (FR-12). Without it, no optional filter is ever sent — see `supports()`.
     */
    constructor(config: ClientConfig, contractVersion?: string, options: ClientOptions = {}) {
        this.apiUrl = config.apiUrl;
        this.token = config.token;
        this.serverContract = contractVersion;
        this.knownFacts = options.facts ?? UNKNOWN_FACTS;
        this.tokenPage = options.tokenPage;
        this.webOrigin = options.webOrigin;
        this.sleep = options.sleep ?? ((ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)));
        this.now = options.now ?? ((): Date => new Date());
    }

    /** What startup introspection learned about the token — unknown fields stay unknown. */
    get facts(): TokenFacts {
        return this.knownFacts;
    }

    /**
     * Whether the QC-Link this client talks to honours an optional query capability.
     *
     * An older QC-Link on the same contract major accepts a newer filter parameter and silently
     * ignores it, so a tool must ask before sending one rather than trust the result.
     */
    supports(feature: ContractFeature): boolean {
        return supportsFeature(this.serverContract, feature);
    }

    /** Where this client is pointed — safe to print, unlike the token. */
    get address(): string {
        return this.apiUrl;
    }

    /**
     * Issue a read against QC-Link.
     *
     * @param path  A path relative to the API root, e.g. `/projects`. **Not a URL** — see
     *              `resolve()` for why that matters.
     * @param query Query parameters; undefined values are dropped rather than sent as "undefined".
     */
    async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<QcLinkResult<T>> {
        let url: URL;
        try {
            url = this.resolve(path);
        } catch {
            return {
                ok: false,
                failure: {
                    kind: 'not_found',
                    message: `Not a valid QC-Link path: ${path}. Paths are relative to the QC-Link API root, such as /projects.`,
                },
            };
        }

        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined) url.searchParams.set(key, String(value));
        }

        // Only a 429 is ever waited on (FR-7): a rate limit is capacity, not a refusal of access.
        // Every other status - 401, 403, 404, 409, 5xx - is answered once and never retried (hard rule 6).
        for (let attempt = 0; ; attempt++) {
            const outcome = await this.once<T>(url);
            if (outcome.kind === 'done') return outcome.result;

            if (outcome.waitSeconds > MAX_WAIT_SECONDS || attempt >= MAX_RATE_LIMIT_RETRIES) {
                return { ok: false, failure: outcome.failure };
            }
            await this.sleep(outcome.waitSeconds * 1000);
        }
    }

    /**
     * One request, one answer. Returns `rate_limited` only for a 429.
     *
     * `method` and `body` exist for `QcLinkWriteClient` (feature 128); this class only ever passes GET.
     */
    protected async once<T>(
        url: URL,
        method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
        body?: unknown
    ): Promise<
        | { readonly kind: 'done'; readonly result: QcLinkResult<T> }
        | { readonly kind: 'rate_limited'; readonly waitSeconds: number; readonly failure: QcLinkFailure }
    > {
        let response: Response;
        try {
            response = await fetch(url, {
                method,
                headers: {
                    // The one place the token is used. It is never logged and never returned.
                    Authorization: `Bearer ${this.token}`,
                    Accept: 'application/json',
                    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                },
                ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
                // A read never legitimately redirects, and following one would carry the bearer
                // token to wherever QC-Link points - since contract 2.0 a refused GitHub App install
                // callback (`/integrations/github/app/callback`, reachable through `qc_link_read`)
                // answers 302 to the web app (#533). A 3xx is therefore classified, not followed.
                redirect: 'manual',
            });
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'unknown error';
            return { kind: 'done', result: { ok: false, failure: unavailable(this.apiUrl, reason) } };
        }

        if (!response.ok) {
            // The body may carry QC-Link's own message and code, which are more useful to a model than
            // the status alone. It may also be HTML from a proxy, so it is read defensively and never
            // trusted to be JSON.
            let detail: string | undefined;
            let code: string | undefined;
            let activeCompanyId: string | undefined;
            let bodyRetryAfter: number | undefined;
            let fieldErrors: string | undefined;
            let runningBatches: number | undefined;
            try {
                const body = (await response.json()) as Record<string, unknown> | null;
                if (typeof body?.message === 'string') detail = body.message;
                if (typeof body?.code === 'string') code = body.code;
                if (typeof body?.activeCompanyId === 'string') activeCompanyId = body.activeCompanyId;
                if (typeof body?.retryAfter === 'number' && body.retryAfter >= 0) bodyRetryAfter = body.retryAfter;
                if (Array.isArray(body?.errors)) fieldErrors = describeFieldErrors(body.errors);
                const ctx = body?.context as Record<string, unknown> | null | undefined;
                if (typeof ctx?.runningBatches === 'number' && ctx.runningBatches >= 0) runningBatches = ctx.runningBatches;
            } catch {
                detail = undefined;
            }

            if (response.status === 429) {
                const waitSeconds =
                    parseRetryAfter(response.headers.get('retry-after'), this.now()) ?? bodyRetryAfter ?? DEFAULT_WAIT_SECONDS;
                const failure = classifyFailure(429, detail, { retryAfterSeconds: waitSeconds });
                return { kind: 'rate_limited', waitSeconds, failure };
            }
            return {
                kind: 'done',
                result: {
                    ok: false,
                    failure: classifyFailure(response.status, detail, {
                        code,
                        fieldErrors,
                        activeCompanyId,
                        runningBatches,
                        facts: this.knownFacts,
                        now: this.now(),
                        tokenPage: this.tokenPage,
                    }),
                },
            };
        }

        try {
            return { kind: 'done', result: { ok: true, data: (await response.json()) as T } };
        } catch {
            return { kind: 'done', result: { ok: false, failure: malformedResponse('JSON') } };
        }
    }

    /**
     * Resolve a caller-supplied path against the configured QC-Link.
     *
     * **This is a security boundary, not a convenience.** `qc_link_read` (FR-11) hands this method a
     * path chosen by a language model. Using `new URL(path, base)` alone would let an absolute URL
     * — `https://example.com/steal` — replace the base entirely and send the user's QC-Link token to
     * another host. So an absolute URL is rejected outright, and the result is re-checked to be
     * under the configured origin before it is used (FC-MCP-57).
     */
    protected resolve(path: string): URL {
        if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) {
            throw new Error('absolute URLs are not accepted');
        }
        const base = new URL(`${this.apiUrl}/`);
        const url = new URL(path.replace(/^\/+/, ''), base);

        if (url.origin !== base.origin || !url.pathname.startsWith(new URL(this.apiUrl).pathname)) {
            throw new Error('path escapes the configured QC-Link');
        }
        return url;
    }
}
