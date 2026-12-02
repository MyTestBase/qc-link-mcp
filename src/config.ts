/**
 * Configuration — feature 106 FR-1 / NFR-1, extended by feature 124 FR-1 / FR-8.
 *
 * Three variables, and one optional setting (`QC_LINK_SOURCE_REPO`, feature 134). There is **no `DB_*` variable and there must never be one** (`BRD-INTEG-2` §7.3):
 * this server reaches QC-Link over HTTP like any other client, which is what keeps a database
 * credential off every QA's laptop.
 *
 * - `QC_LINK_API_URL` — the full API root, exactly as before. Wins for requests when both are set.
 * - `QC_LINK_URL` — the API host's origin; the API root is found by discovery. Either one is enough.
 * - `QC_LINK_TOKEN` — a personal access token, created at `<QC-Link web address>/settings?tab=pat`.
 */
import { checkTokenShape } from './client/token.js';

/** What the HTTP client needs: a resolved API root and the token. */
export interface ClientConfig {
    readonly apiUrl: string;
    /** The user's personal access token. Never logged, never included in an error. */
    readonly token: string;
}

export interface Config {
    /** `QC_LINK_API_URL`, when set: QC-Link's API root, e.g. `http://localhost:3000/api/v1`. */
    readonly apiUrl?: string | undefined;
    /** `QC_LINK_URL`, when set, reduced to its origin. */
    readonly qcLinkUrl?: string | undefined;
    /** The user's personal access token, trimmed and shape-checked. Never logged. */
    readonly token: string;
    /** A 69-character token minted before feature 124. */
    readonly legacyToken: boolean;
    /** `QC_LINK_SOURCE_REPO`: the repository the source IDs of cases written by this server belong to (feature 134). Not a secret. */
    readonly sourceRepo: string;
}

/** The repository the backend's backfill gave existing `source:<id>` cases (feature 134 D-3). */
export const DEFAULT_SOURCE_REPO = 'example-functional-cases';

export class ConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ConfigError';
    }
}

const TOKEN_VAR = 'QC_LINK_TOKEN';
const URL_VAR = 'QC_LINK_API_URL';
const WEB_VAR = 'QC_LINK_URL';
const SOURCE_REPO_VAR = 'QC_LINK_SOURCE_REPO';

const parseHttpAddress = (name: string, value: string): URL => {
    let parsed: URL;
    try {
        parsed = new URL(value);
    } catch {
        // The value is echoed because a URL is not a secret and a typo is the likeliest cause.
        throw new ConfigError(`${name} is not a valid URL: ${value}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new ConfigError(`${name} must be an http or https URL, got ${parsed.protocol}`);
    }
    return parsed;
};

/**
 * Read and validate configuration once, at startup.
 *
 * Failures **name the variable** (106 AC-1.2) — and a token that does not look like a token is
 * refused here, locally, with a message that never prints it (124 FR-1). Note what is *not*
 * validated here: whether the token actually works. That is asked of QC-Link later, in its own step.
 */
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
    const apiUrl = env[URL_VAR]?.trim();
    const webUrl = env[WEB_VAR]?.trim();
    const rawToken = env[TOKEN_VAR];

    if (!apiUrl && !webUrl) {
        throw new ConfigError(
            `Neither ${URL_VAR} nor ${WEB_VAR} is set. Set ${URL_VAR} to your QC-Link API root (for example http://localhost:3000/api/v1) or ${WEB_VAR} to your QC-Link API host (for example https://api.example.com).`
        );
    }
    if (!rawToken?.trim()) {
        throw new ConfigError(
            `${TOKEN_VAR} is not set. Create a personal access token at Settings → API tokens in QC-Link (<QC-Link web address>/settings?tab=pat) and set it here.`
        );
    }

    const parsedApi = apiUrl ? parseHttpAddress(URL_VAR, apiUrl) : undefined;
    const parsedWeb = webUrl ? parseHttpAddress(WEB_VAR, webUrl) : undefined;

    const checked = checkTokenShape(rawToken);
    if (!checked.ok) throw new ConfigError(checked.message);

    return {
        apiUrl: apiUrl && parsedApi ? apiUrl.replace(/\/+$/, '') : undefined,
        qcLinkUrl: parsedWeb?.origin,
        token: checked.token,
        legacyToken: checked.legacy,
        // Blank falls back to the default (134 AC-5.2).
        sourceRepo: env[SOURCE_REPO_VAR]?.trim() || DEFAULT_SOURCE_REPO,
    };
};

/**
 * A description of the configuration that is safe to print.
 *
 * NFR-1 says the token reaches no log line at any level. The way that rule gets broken is someone
 * logging "the config" for debugging, so the only rendering of a `Config` that exists omits it.
 */
export const describeConfig = (config: Config): string =>
    `QC-Link at ${config.apiUrl ?? config.qcLinkUrl ?? 'an unset address'}, authenticating with a personal access token (value not shown)`;
