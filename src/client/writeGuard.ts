import { readOnlyMessage, type QcLinkFailure } from './errors.js';
import { GENERIC_TOKEN_PAGE } from './token.js';
import type { TokenFacts } from './tokenFacts.js';

/**
 * The write guard — feature 124, FR-4 / TD-5.
 *
 * **Every future write tool (`BRD-INTEG-2.2`, W0-W5) must call this before it builds a request.**
 * It is advisory: QC-Link's `403 TOKEN_READ_ONLY` is the authority, and this only spares a round trip
 * and gives a better message. When the permission is unknown (a QC-Link older than contract 2.5, a
 * failed introspection) it allows the call — QC-Link decides. It never widens access (Principle VI).
 *
 * No tool calls it yet, and `QcLinkClient` still has no write method (106 FR-14, FR-4 AC-4.5).
 */
export const requireWritePermission = (
    facts: TokenFacts,
    tokenPage: string = GENERIC_TOKEN_PAGE
): QcLinkFailure | undefined =>
    facts.permission === 'read' ? { kind: 'token_read_only', message: readOnlyMessage(tokenPage) } : undefined;
