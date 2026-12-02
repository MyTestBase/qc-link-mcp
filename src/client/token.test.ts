import { describe, it, expect } from 'vitest';
import { checkTokenShape, withChecksum, TOKEN_LENGTH, LEGACY_TOKEN_LENGTH } from './token.js';

const RANDOM = 'deadbeef'.repeat(8); // 64 hex, recognisable so a leak is greppable
const LEGACY = `qclp_${RANDOM}`;
const FULL = withChecksum(LEGACY);

const refusalOf = (value: string): { problem: string; message: string } => {
    const result = checkTokenShape(value);
    if (result.ok) throw new Error('expected a refusal');
    return result;
};

/** Whether any run of 4+ characters of the token appears in the message (NFR-1). */
const leaksRun = (token: string, message: string): boolean => {
    for (let i = 0; i + 4 <= token.length; i++) {
        if (message.includes(token.slice(i, i + 4))) return true;
    }
    return false;
};

describe('FR-1: token shape and checksum', () => {
    it('[FR-1] FC-TOK-1 AC-1.1: a 75-character token with a correct checksum is accepted', () => {
        expect(FULL).toHaveLength(TOKEN_LENGTH);
        expect(checkTokenShape(FULL)).toEqual({ ok: true, token: FULL, legacy: false });
    });

    it('[FR-1] FC-TOK-2 AC-1.1: a 69-character legacy token is accepted and flagged legacy', () => {
        expect(LEGACY).toHaveLength(LEGACY_TOKEN_LENGTH);
        expect(checkTokenShape(LEGACY)).toEqual({ ok: true, token: LEGACY, legacy: true });
    });

    it('[FR-1] FC-TOK-3 AC-1.2: a value without the qclp_ prefix is refused and the message names the prefix', () => {
        for (const value of [`ghp_${RANDOM}${'a'.repeat(5)}`, 'eyJhbGciOiJIUzI1NiJ9.e30.abc', RANDOM]) {
            const result = refusalOf(value);
            expect(result.problem).toBe('prefix');
            expect(result.message).toContain('qclp_');
        }
    });

    it('[FR-1] FC-TOK-4 AC-1.2: lengths 68, 70, 74 and 76 are refused naming the length; 69 and 75 pass', () => {
        for (const length of [68, 70, 74, 76]) {
            const value = `qclp_${'a'.repeat(length - 5)}`;
            const result = refusalOf(value);
            expect(result.problem).toBe('length');
            expect(result.message).toContain(`${length} characters`);
        }
        expect(checkTokenShape(`qclp_${'a'.repeat(64)}`).ok).toBe(true);
        expect(checkTokenShape(withChecksum(`qclp_${'a'.repeat(64)}`)).ok).toBe(true);
    });

    it('[FR-1] FC-TOK-5 AC-1.2: a non-hex character is refused naming the characters', () => {
        for (const bad of ['g', '-', 'é']) {
            const value = `qclp_${bad}${'a'.repeat(63)}`;
            const result = refusalOf(value);
            expect(result.problem).toBe('characters');
            expect(result.message).toContain('hexadecimal');
        }
    });

    it('[FR-1] FC-TOK-6 AC-1.2: whitespace inside the token is refused without printing surrounding text', () => {
        for (const sep of [' ', '\t']) {
            const value = `${FULL.slice(0, 20)}${sep}${FULL.slice(20)}`;
            const result = refusalOf(value);
            expect(result.problem).toBe('whitespace');
            expect(leaksRun(FULL, result.message)).toBe(false);
        }
    });

    it('[FR-1] FC-TOK-7 AC-1.3: a flipped checksum character is refused as cut short or mistyped', () => {
        const flipped = `${FULL.slice(0, -1)}${FULL.endsWith('0') ? '1' : '0'}`;
        const result = refusalOf(flipped);
        expect(result.problem).toBe('checksum');
        expect(result.message).toMatch(/cut short or mistyped/);
    });

    it('[FR-1] FC-TOK-8 AC-1.4: surrounding whitespace and a trailing newline are trimmed and accepted', () => {
        expect(checkTokenShape(`  ${FULL}\n`)).toEqual({ ok: true, token: FULL, legacy: false });
    });

    it('[FR-1] [NFR-1] FC-TOK-10 AC-1.5: no refusal contains the token or any run of 4+ of its characters', () => {
        const cases = [
            FULL.slice(0, -8), // cut short
            `${FULL.slice(0, -1)}${FULL.endsWith('0') ? '1' : '0'}`, // checksum
            `${FULL.slice(0, 30)} ${FULL.slice(30)}`, // inner space
            `${FULL.slice(0, 10)}g${FULL.slice(11)}`, // non-hex
        ];
        for (const value of cases) {
            const result = refusalOf(value);
            expect(leaksRun(value.replace(/qclp_/, ''), result.message)).toBe(false);
        }
    });

    it('[FR-1] FC-TOK-11 AC-1.5: every refusal points to the token-creation page', () => {
        for (const value of ['nope', FULL.slice(0, 40), `qclp_${'z'.repeat(64)}`]) {
            expect(refusalOf(value).message).toContain('/settings?tab=pat');
        }
    });
});
