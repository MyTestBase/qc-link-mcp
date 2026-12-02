import { describe, it, expect } from 'vitest';
import { classifyFailure, isFailure, type QcLinkResult } from './errors.js';

/**
 * FR-2 — the refusal taxonomy.
 *
 * Hard rule 5: never mask a refusal. `catch { return [] }` around an API call is the worst line that
 * can be written in this codebase, because the model above reads an empty list as "there is nothing
 * there" rather than "you may not see this" — and then tells a QA their project has no test cases.
 *
 * The defence is structural rather than disciplinary: a failure is not shaped like a collection, so
 * it cannot be returned as one.
 */
describe('FR-2: a refusal is a typed failure, never an absence', () => {
    it('[FR-2] AC-2.2 / FC-MCP-41: 403 classifies as refused, not as empty', () => {
        expect(classifyFailure(403).kind).toBe('refused');
    });

    it('[FR-2] AC-2.3 / FC-MCP-40: 401 classifies as unauthenticated', () => {
        expect(classifyFailure(401).kind).toBe('unauthenticated');
    });

    it('[FR-2] AC-2.2 / FC-MCP-42: 404 classifies as not found', () => {
        expect(classifyFailure(404).kind).toBe('not_found');
    });

    it('[FR-2] FC-MCP-43: 409 classifies as a conflict', () => {
        expect(classifyFailure(409).kind).toBe('conflict');
    });

    it('[FR-2] FC-MCP-44: 429 classifies as rate limited', () => {
        expect(classifyFailure(429).kind).toBe('rate_limited');
    });

    it('[FR-2] FC-MCP-45: 500 classifies as a server error', () => {
        expect(classifyFailure(500).kind).toBe('server_error');
    });

    it('[FR-2] a 3xx classifies as redirected, not as a server error or an empty result', () => {
        for (const status of [301, 302, 303, 307, 308]) {
            expect(classifyFailure(status).kind).toBe('redirected');
        }
    });

    it('[FR-2] every failure carries a message a model can act on', () => {
        for (const status of [302, 401, 403, 404, 409, 429, 500, 503]) {
            expect(classifyFailure(status).message.length).toBeGreaterThan(0);
        }
    });

    it('[FR-2] FC-MCP-46: an empty collection is a SUCCESS, distinguishable from every refusal', () => {
        // The control case. Without it the rule above is satisfiable by a server that errors on
        // everything, which is equally useless in the opposite direction.
        const empty: QcLinkResult<string[]> = { ok: true, data: [] };

        expect(isFailure(empty)).toBe(false);
        expect(empty.ok && empty.data).toEqual([]);
    });

    it('[FR-2] a failure and an empty success are not interchangeable at the type level', () => {
        const refusal: QcLinkResult<string[]> = { ok: false, failure: classifyFailure(403) };

        expect(isFailure(refusal)).toBe(true);
        // The property that matters: nothing can read `.data` off a refusal, so no tool can return
        // a refusal's "contents" as an empty list.
        expect('data' in refusal).toBe(false);
    });
});

describe('FR-9 (feature 129): coded closed-cycle and automation refusals', () => {
    it('[FR-9] AC-9.1: CYCLE_AUTOMATION_IN_PROGRESS keeps QC-Link\'s sentence, adds the count and says what to do', () => {
        const failure = classifyFailure(409, '2 automation runs are still going for this test cycle. Wait for them to finish, then close the cycle.', {
            code: 'CYCLE_AUTOMATION_IN_PROGRESS',
            runningBatches: 2,
        });

        expect(failure.kind).toBe('conflict');
        expect(failure.code).toBe('CYCLE_AUTOMATION_IN_PROGRESS');
        expect(failure.message).toContain('automation is still running');
        expect(failure.message).toContain('2 automation runs are still going');
        expect(failure.message).toContain('QC-Link counts 2 automation runs');
        expect(failure.message).toContain('close the cycle again');
        expect(failure.message).toContain('Nothing was changed');
    });

    it('[FR-9] AC-9.1: one run is singular, and no count is invented when QC-Link sent none', () => {
        expect(classifyFailure(409, 'x', { code: 'CYCLE_AUTOMATION_IN_PROGRESS', runningBatches: 1 }).message).toContain('QC-Link counts 1 automation run still going');
        expect(classifyFailure(409, 'x', { code: 'CYCLE_AUTOMATION_IN_PROGRESS' }).message).not.toContain('QC-Link counts');
    });

    it('[FR-9] AC-9.2: CYCLE_CLOSED says the cycle can no longer change and points at duplicate_test_cycle', () => {
        const failure = classifyFailure(409, 'This test cycle is closed and can no longer be changed.', { code: 'CYCLE_CLOSED' });

        expect(failure.kind).toBe('conflict');
        expect(failure.code).toBe('CYCLE_CLOSED');
        expect(failure.message).toContain('closed, so it can no longer change');
        expect(failure.message).toContain('duplicate_test_cycle');
        expect(failure.message).toContain('Nothing was changed');
    });

    it('[FR-9] AC-9.3: another 409, or the same codes on another status, is not turned into these words', () => {
        expect(classifyFailure(409, 'stale edit', { code: 'SOMETHING_ELSE' }).message).not.toContain('duplicate_test_cycle');
        expect(classifyFailure(500, 'boom', { code: 'CYCLE_CLOSED' }).message).not.toContain('duplicate_test_cycle');
        expect(classifyFailure(409, 'x', { code: 'CYCLE_AUTOMATION_IN_PROGRESS', runningBatches: 2 }).message).not.toMatch(/qclp_|stack/i);
    });
});
