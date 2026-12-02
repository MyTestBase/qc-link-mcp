/**
 * What the server has learned about its token — feature 124, plan decision 1.
 *
 * An immutable value, not a global: it is produced once at startup (introspection) and handed to
 * `QcLinkClient`, as the contract version already is. Every field is optional because **unknown is a
 * first-class state** — a QC-Link older than contract 2.5 cannot say, and an introspection call can
 * fail. Code that reads a fact must decide what unknown means; it never guesses.
 */
export type TokenPermission = 'read' | 'read_write';

export interface TokenFacts {
    readonly tokenName?: string | undefined;
    readonly permission?: TokenPermission | undefined;
    readonly expiresAt?: Date | undefined;
    /** Absent on QC-Link responses that predate `createdAt`; the expiry warning then uses 7 days (TD-6). */
    readonly createdAt?: Date | undefined;
    readonly status?: string | undefined;
    readonly isLegacy?: boolean | undefined;
    readonly companyId?: string | undefined;
    readonly companyName?: string | undefined;
    /** Name only. The owner's email is deliberately not kept (TD-10). */
    readonly ownerName?: string | undefined;
    readonly ownerRole?: string | undefined;
}

/** Nothing known: the facts of a pre-2.5 QC-Link or a failed introspection. */
export const UNKNOWN_FACTS: TokenFacts = {};

/** A date as a message states it: calendar day, UTC, unambiguous. */
export const formatEnd = (date: Date): string => `${date.toISOString().slice(0, 10)} (UTC)`;
