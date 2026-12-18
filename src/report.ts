import { formatEnd, type TokenFacts } from './client/tokenFacts.js';

/**
 * The startup report and the assistant's view of the connection — feature 124, FR-2 / FR-3 / TD-6 /
 * TD-10 / TD-11.
 *
 * Pure: facts in, text out, with an injectable clock. It states the instance, the owner's **name and
 * role** (never the email — a banner goes to client logs that people paste into tickets), the company,
 * the permission and the end date, and it never contains the token (NFR-1) because it is never given
 * it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_WARNING_DAYS = 7;
const LIFETIME_FRACTION = 0.25;

/** How the facts were obtained — decides what the report may claim. */
export type FactsSource = 'introspected' | 'contract_too_old' | 'unverified';

export interface ReportInput {
    readonly source: FactsSource;
    readonly facts: TokenFacts;
    /** Present only for `unverified`: why QC-Link could not be asked or read. */
    readonly reason?: string | undefined;
    readonly instance?: string | undefined;
    readonly address: string;
    readonly contract?: string | undefined;
    /** Whether the configured token has the 69-character Legacy shape. */
    readonly legacyShape: boolean;
    readonly tokenPage: string;
    readonly now: Date;
}

/**
 * The remaining time at or below which the server warns: `min(7 days, 25 % of the token's lifetime)`
 * when `createdAt` is known (TD-6), else 7 days. A `createdAt` that is not before `expiresAt` is
 * ignored (AC-3.5).
 */
export const warningThresholdMs = (facts: TokenFacts): number => {
    const week = DEFAULT_WARNING_DAYS * DAY_MS;
    if (!facts.createdAt || !facts.expiresAt) return week;
    const lifetime = facts.expiresAt.getTime() - facts.createdAt.getTime();
    if (!(lifetime > 0)) return week;
    return Math.min(week, lifetime * LIFETIME_FRACTION);
};

/** Whether to warn: the end date is known and no more than the threshold remains. Unknown -> no warning (AC-3.4). */
export const shouldWarn = (facts: TokenFacts, now: Date): boolean => {
    if (!facts.expiresAt) return false;
    return facts.expiresAt.getTime() - now.getTime() <= warningThresholdMs(facts);
};

const remainingPhrase = (end: Date, now: Date): string => {
    const ms = end.getTime() - now.getTime();
    if (ms <= 0) return 'has ended';
    const hours = Math.floor(ms / (60 * 60 * 1000));
    if (hours >= 48) return `in ${Math.floor(hours / 24)} days`;
    return hours <= 1 ? 'in about an hour' : `in ${hours} hours`;
};

export interface Report {
    /** Lines for stderr, in order. */
    readonly lines: readonly string[];
    /** The `instructions` text the MCP server gives the assistant. */
    readonly instructions: string;
}

export const buildReport = (input: ReportInput): Report => {
    const { facts, now, tokenPage } = input;
    const where = input.instance ? `${input.instance} (${input.address})` : input.address;
    const isLegacy = facts.isLegacy ?? input.legacyShape;
    const lines: string[] = [];
    const facing: string[] = [];

    if (input.source === 'introspected') {
        const who = facts.ownerName
            ? `${facts.ownerName}${facts.ownerRole ? ` (${facts.ownerRole})` : ''}`
            : 'the token owner';
        const permission = facts.permission === 'read_write' ? 'read-write' : facts.permission === 'read' ? 'read-only' : 'unknown';
        const company = facts.companyName ? `, in company ${facts.companyName}` : '';
        const label = facts.tokenName ? ` "${facts.tokenName}"` : '';
        const ending = facts.expiresAt ? `, ending ${formatEnd(facts.expiresAt)}` : '';
        const sentence = `connected to ${where} as ${who}${company}, using token${label} with ${permission} permission${ending}.`;
        lines.push(sentence);
        facing.push(`QC-Link connection: ${sentence}`);
        if (facts.permission === 'read') {
            facing.push('This token is read-only: QC-Link will refuse any attempt to change data with it.');
        }
        if (facts.permission === 'read_write') {
            facing.push(
                'This token is read-write, so you also have tools that change QC-Link (create_test_cycle, update_test_cycle_status, duplicate_test_cycle, update_test_cycle_cases, record_test_results, set_cycle_results_by_filter, create_test_case, update_test_case, define_custom_field, link_test_case_requirements, link_test_case_issues, sync_test_cases, create_shared_step, update_shared_step, delete_shared_step, link_automation, unlink_automation, verify_automation_links, create_cycle_report_share). Use them only when the user asks for that change, say what you are about to change first, never send a failed write again without telling the user, and remember that only two things here can delete: delete_shared_step (one shared step group, only when no case uses it) and unlink_automation (one automation link of one case, never the case).'
            );
        }
    } else if (input.source === 'contract_too_old') {
        const sentence = `connected to ${where}. The token's permission and expiry are unknown because this QC-Link (API contract ${input.contract ?? 'unknown'}) predates token introspection, which needs contract 2.5.`;
        lines.push(sentence);
        facing.push(`QC-Link connection: ${sentence}`);
    } else {
        const sentence = `connected to ${where}, but the token could not be verified (${input.reason ?? 'unknown reason'}). Its permission and expiry are unknown.`;
        lines.push(sentence);
        facing.push(`QC-Link connection: ${sentence}`);
    }

    if (isLegacy) {
        const ends = facts.expiresAt ? ` Its end date is ${formatEnd(facts.expiresAt)}.` : '';
        const note = `This is a Legacy token (minted before named tokens).${ends} Create a named token at ${tokenPage} and switch to it.`;
        lines.push(`warning: ${note}`);
        facing.push(note);
    }

    if (facts.expiresAt && shouldWarn(facts, now)) {
        const note = `This token ends ${formatEnd(facts.expiresAt)} (${remainingPhrase(facts.expiresAt, now)}). Create a new token at ${tokenPage}, update QC_LINK_TOKEN and restart qc-link-mcp before then.`;
        lines.push(`warning: ${note}`);
        facing.push(`Warning: ${note}`);
    }

    return { lines, instructions: facing.join('\n') };
};
