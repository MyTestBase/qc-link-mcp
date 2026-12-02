import { createHash } from 'node:crypto';

/**
 * Personal access token shape check — feature 124, FR-1.
 *
 * A **local** check: no request is made, so a typo can never be confused with an unreachable QC-Link.
 * The messages never contain the token or any fragment of it (NFR-1, hard rule 7); the *length* is
 * the one fact about the value they may state.
 *
 * The checksum rule is copied from the backend (`src/utils/personalAccessToken.ts`, feature 124
 * TD-3): the first six hex characters of the SHA-256 of everything before them. Recorded as a
 * dependency in the spec (TD-4) — if the backend changes it, this must follow.
 */

export const TOKEN_PREFIX = 'qclp_';
const RANDOM_LENGTH = 64;
const CHECKSUM_LENGTH = 6;
export const LEGACY_TOKEN_LENGTH = TOKEN_PREFIX.length + RANDOM_LENGTH;
export const TOKEN_LENGTH = LEGACY_TOKEN_LENGTH + CHECKSUM_LENGTH;

/** Where a user creates a token when QC-Link has not told us its own link. */
export const GENERIC_TOKEN_PAGE = 'Settings → API tokens in QC-Link (<QC-Link web address>/settings?tab=pat)';

export type TokenProblem = 'whitespace' | 'prefix' | 'length' | 'characters' | 'checksum';

export type TokenCheck =
    | { readonly ok: true; readonly token: string; readonly legacy: boolean }
    | { readonly ok: false; readonly problem: TokenProblem; readonly message: string };

const checksumOf = (prefixedRandom: string): string =>
    createHash('sha256').update(prefixedRandom).digest('hex').slice(0, CHECKSUM_LENGTH);

const refuse = (problem: TokenProblem, detail: string): TokenCheck => ({
    ok: false,
    problem,
    message: `QC_LINK_TOKEN ${detail} Create a new token at ${GENERIC_TOKEN_PAGE} and copy it whole.`,
});

/** Check a configured token. Surrounding whitespace (a pasted newline) is removed first (AC-1.4). */
export const checkTokenShape = (raw: string): TokenCheck => {
    const token = raw.trim();

    if (/\s/.test(token)) {
        return refuse('whitespace', 'contains a space or line break inside it, so it was not copied as one piece.');
    }
    if (!token.startsWith(TOKEN_PREFIX)) {
        return refuse(
            'prefix',
            `does not start with "${TOKEN_PREFIX}", so it is not a QC-Link personal access token (a GitHub token or a session token will not work here).`
        );
    }
    if (token.length !== LEGACY_TOKEN_LENGTH && token.length !== TOKEN_LENGTH) {
        return refuse(
            'length',
            `has ${token.length} characters; a QC-Link token has ${TOKEN_LENGTH} (or ${LEGACY_TOKEN_LENGTH} for a Legacy token). It looks cut short or has extra characters.`
        );
    }
    if (!/^[0-9a-fA-F]+$/.test(token.slice(TOKEN_PREFIX.length))) {
        return refuse('characters', `has characters that are not hexadecimal (0-9, a-f) after "${TOKEN_PREFIX}".`);
    }
    if (token.length === TOKEN_LENGTH && token.slice(LEGACY_TOKEN_LENGTH) !== checksumOf(token.slice(0, LEGACY_TOKEN_LENGTH))) {
        return refuse('checksum', 'fails its built-in check, so it looks cut short or mistyped.');
    }
    return { ok: true, token, legacy: token.length === LEGACY_TOKEN_LENGTH };
};

/** Test support and nothing else: append the checksum to a `qclp_` + 64-hex string. */
export const withChecksum = (prefixedRandom: string): string => `${prefixedRandom}${checksumOf(prefixedRandom)}`;
