import { describe, it, expect } from 'vitest';
import { buildReport, shouldWarn, warningThresholdMs, type ReportInput } from './report.js';
import type { TokenFacts } from './client/tokenFacts.js';

const NOW = new Date('2026-10-26T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PAGE = 'https://web.example.com/settings?tab=pat';

const inDays = (days: number): Date => new Date(NOW.getTime() + days * DAY);

const facts = (overrides: Partial<TokenFacts> = {}): TokenFacts => ({
    tokenName: 'MCP laptop',
    permission: 'read_write',
    expiresAt: inDays(30),
    isLegacy: false,
    companyName: 'Acme Ltd',
    ownerName: 'Quinn Ayres',
    ownerRole: 'qa_engineer',
    ...overrides,
});

const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
    source: 'introspected',
    facts: facts(),
    instance: 'QC-Link',
    address: 'https://api.example.com/api/v1',
    contract: '2.5',
    legacyShape: false,
    tokenPage: PAGE,
    now: NOW,
    ...overrides,
});

describe('FR-3: the expiry warning threshold (TD-6)', () => {
    it('[FR-3] AC-3.3 FC-TOK-54: with no createdAt, exactly 168 h warns and one second more does not', () => {
        expect(shouldWarn(facts({ expiresAt: new Date(NOW.getTime() + 7 * DAY) }), NOW)).toBe(true);
        expect(shouldWarn(facts({ expiresAt: new Date(NOW.getTime() + 7 * DAY + 1000) }), NOW)).toBe(false);
        expect(shouldWarn(facts({ expiresAt: new Date(NOW.getTime() + 6 * DAY + 23 * HOUR) }), NOW)).toBe(true);
    });

    it('[FR-3] AC-3.1 TD-6: with createdAt the threshold is min(7 days, 25 % of the lifetime)', () => {
        const week = warningThresholdMs(facts({ createdAt: inDays(-0), expiresAt: inDays(7) }));
        expect(week).toBe(42 * HOUR); // a 7-day token warns from 42 hours remaining
        expect(warningThresholdMs(facts({ createdAt: inDays(0), expiresAt: inDays(30) }))).toBe(7 * DAY);
        expect(warningThresholdMs(facts({ createdAt: inDays(0), expiresAt: inDays(365) }))).toBe(7 * DAY);
        expect(warningThresholdMs(facts({ createdAt: inDays(0), expiresAt: inDays(90) }))).toBe(7 * DAY);
    });

    it('[FR-3] AC-3.1: a fresh default (7-day) token does not warn; the same token at 41 hours does', () => {
        const created = NOW;
        expect(shouldWarn(facts({ createdAt: created, expiresAt: inDays(7) }), NOW)).toBe(false);
        expect(shouldWarn(facts({ createdAt: new Date(NOW.getTime() - 7 * DAY + 41 * HOUR), expiresAt: new Date(NOW.getTime() + 41 * HOUR) }), NOW)).toBe(true);
    });

    it('[FR-3] AC-3.5: a createdAt that is missing, equal to or after expiresAt falls back to 7 days', () => {
        for (const createdAt of [undefined, inDays(30), inDays(31)]) {
            expect(warningThresholdMs(facts({ createdAt, expiresAt: inDays(30) }))).toBe(7 * DAY);
        }
    });

    it('[FR-3] AC-3.4 FC-TOK-56: unknown expiry never warns', () => {
        expect(shouldWarn(facts({ expiresAt: undefined }), NOW)).toBe(false);
        const report = buildReport(input({ source: 'unverified', reason: 'status 500', facts: {} }));
        expect(report.lines.join('\n')).not.toMatch(/warning/);
        expect(report.instructions).not.toMatch(/Warning/);
    });
});

describe('FR-2, FR-3: the report and the assistant instructions', () => {
    it('[FR-2] AC-2.2 FC-TOK-48: names instance, owner and role, company, permission and end date; no email', () => {
        const text = buildReport(input()).lines.join('\n');
        for (const part of ['QC-Link', 'Quinn Ayres', 'qa_engineer', 'Acme Ltd', 'read-write', '2026-11-25']) {
            expect(text).toContain(part);
        }
        expect(text).not.toMatch(/@/);
    });

    it('[FR-2] AC-2.3 FC-TOK-49: the instructions carry the same facts', () => {
        const { instructions } = buildReport(input());
        for (const part of ['QC-Link', 'Quinn Ayres', 'Acme Ltd', 'read-write', '2026-11-25']) {
            expect(instructions).toContain(part);
        }
    });

    it('[FR-2] a read token says read-only, in the report and the instructions', () => {
        const report = buildReport(input({ facts: facts({ permission: 'read' }) }));
        expect(report.lines.join('\n')).toContain('read-only');
        expect(report.instructions).toMatch(/read-only/);
    });

    it('[FR-3] AC-3.1 AC-3.2 FC-TOK-55: a warning appears in the report and the instructions with the date and page', () => {
        const report = buildReport(input({ facts: facts({ expiresAt: inDays(3) }) }));
        const lines = report.lines.join('\n');
        for (const text of [lines, report.instructions]) {
            expect(text).toContain('2026-10-29');
            expect(text).toContain(PAGE);
        }
        expect(lines).toContain('warning:');
    });

    it('[FR-3] AC-3.1 FC-TOK-54: more than 7 days carries the date but no warning', () => {
        const report = buildReport(input({ facts: facts({ expiresAt: inDays(30) }) }));
        expect(report.lines.join('\n')).not.toMatch(/warning/);
        expect(report.lines.join('\n')).toContain('2026-11-25');
    });

    it('[FR-2] AC-2.7 FC-TOK-53: a Legacy token says Legacy, its end date and recommends a named token', () => {
        const report = buildReport(input({ facts: facts({ isLegacy: true }), legacyShape: true }));
        const text = report.lines.join('\n');
        expect(text).toContain('Legacy');
        expect(text).toContain('2026-11-25');
        expect(text).toMatch(/Create a named token at/);
    });

    it('[FR-2] AC-2.4 FC-TOK-50: a pre-2.5 contract says permission and expiry are unknown and 2.5 is needed', () => {
        const report = buildReport(input({ source: 'contract_too_old', facts: {}, contract: '2.0' }));
        const text = report.lines.join('\n');
        expect(text).toMatch(/unknown/);
        expect(text).toContain('contract 2.5');
        expect(text).toContain('2.0');
        expect(report.instructions).toMatch(/unknown/);
    });

    it('[FR-2] a pre-2.5 contract with a Legacy-shaped token still flags Legacy, from the token shape', () => {
        const report = buildReport(input({ source: 'contract_too_old', facts: {}, legacyShape: true }));
        expect(report.lines.join('\n')).toContain('Legacy');
    });

    it('[FR-2] AC-2.5 FC-TOK-51: an unverified token says it could not be verified', () => {
        const report = buildReport(input({ source: 'unverified', reason: 'QC-Link answered status 500', facts: {} }));
        expect(report.lines.join('\n')).toMatch(/could not be verified \(QC-Link answered status 500\)/);
    });

    it('[FR-2] with no instance name the address is the identity', () => {
        const text = buildReport(input({ instance: undefined })).lines.join('\n');
        expect(text).toContain('https://api.example.com/api/v1');
    });

    it('[FR-3] the remaining time reads in hours under two days and days beyond', () => {
        expect(buildReport(input({ facts: facts({ expiresAt: new Date(NOW.getTime() + 5 * HOUR) }) })).lines.join('\n')).toContain('in 5 hours');
        expect(buildReport(input({ facts: facts({ expiresAt: inDays(3) }) })).lines.join('\n')).toContain('in 3 days');
        expect(buildReport(input({ facts: facts({ expiresAt: new Date(NOW.getTime() + HOUR + 60_000) }) })).lines.join('\n')).toContain('in about an hour');
    });
});

describe('FR-4, NFR-1 (feature 135): the read-write instructions list every write tool and name the one delete', () => {
    it('[NFR-1] every tool in the write registry is named in the instructions for a read-write token', async () => {
        const { WRITE_TOOL_REGISTRY } = await import('./tools/writeRegistry.js');
        const { instructions } = buildReport(input());
        for (const tool of WRITE_TOOL_REGISTRY) expect(instructions, tool.name).toContain(tool.name);
    });

    it('[FR-4][136 FR-3] the instructions no longer claim nothing can delete; they name delete_shared_step and unlink_automation as the only two deletions', () => {
        const { instructions } = buildReport(input());
        expect(instructions).not.toContain('nothing here can delete');
        expect(instructions).toContain('only two things here can delete: delete_shared_step');
        expect(instructions).toContain('unlink_automation (one automation link of one case, never the case)');
    });

    it('[FR-4] a read-only token\'s instructions mention none of the write tools', () => {
        const { instructions } = buildReport(input({ facts: facts({ permission: 'read' }) }));
        expect(instructions).not.toContain('delete_shared_step');
    });
});
