import { describe, it, expect } from 'vitest';
import { toTestCaseDetail } from './entities.js';
import { normalisePageRequest, buildPage, boundResponse, MAX_PAGE_SIZE, MAX_RESPONSE_CHARS, DEFAULT_PAGE_SIZE } from './paging.js';

describe('FR-10, NFR-2: collections are bounded and continuable', () => {
    it('[FR-10] AC-10.1 / FC-MCP-47: no size given means a bounded default, never everything', () => {
        expect(normalisePageRequest().pageSize).toBe(DEFAULT_PAGE_SIZE);
        expect(normalisePageRequest().page).toBe(1);
    });

    it('[FR-10] FC-MCP-51: an oversized request is clamped, not refused', () => {
        // A model asking for 500 should get the first 100 with a note, not an error it retries.
        expect(normalisePageRequest(1, 500).pageSize).toBe(MAX_PAGE_SIZE);
    });

    it('[FR-10] FC-MCP-51: nonsense page values fall back rather than throwing', () => {
        expect(normalisePageRequest(0, 0).page).toBe(1);
        expect(normalisePageRequest(-5, -5).pageSize).toBe(DEFAULT_PAGE_SIZE);
        expect(normalisePageRequest(Number.NaN, Number.NaN).page).toBe(1);
        expect(normalisePageRequest(1.7, 10.9).page).toBe(1);
    });

    it('[FR-10] AC-10.2 / FC-MCP-48: a bounded result states the total and how to get more', () => {
        const page = buildPage(['a', 'b'], 40, { page: 1, pageSize: 2 });

        expect(page.total).toBe(40);
        expect(page.hasMore).toBe(true);
        expect(page.more).toContain('page 2');
    });

    it('[FR-10] AC-10.4 / FC-MCP-50: a page past the end is empty, not an error', () => {
        const page = buildPage([], 10, { page: 99, pageSize: 25 });

        expect(page.items).toEqual([]);
        expect(page.hasMore).toBe(false);
    });

    it('[FR-8] AC-8.2 / FC-MCP-46: a genuinely empty result says so, and does not read as a refusal', () => {
        const page = buildPage([], 0, { page: 1, pageSize: 25 });

        expect(page.more).toContain('not a refusal');
    });

    it('[NFR-2] FC-MCP-52: an oversized response is truncated and says it was', () => {
        const bounded = boundResponse('x'.repeat(MAX_RESPONSE_CHARS * 2));

        expect(bounded.length).toBeLessThanOrEqual(MAX_RESPONSE_CHARS);
        // Silent truncation is worse than truncation: the model would treat it as complete.
        expect(bounded).toContain('truncated');
    });

    it('[NFR-2] a response within the bound is returned untouched', () => {
        expect(boundResponse('small')).toBe('small');
    });
});

describe('FR-6: steps keep the shared step group they came from', () => {
    it('[FR-6] AC-6.1: sourceSharedStepGroupId becomes sharedStep: {id}; null, empty and absent add no key', () => {
        const detail = toTestCaseDetail({
            id: 'tc-1',
            typedSteps: [
                { ordinal: 1, action: 'From a group', sourceSharedStepGroupId: 'g-1' },
                { ordinal: 2, action: 'Null', sourceSharedStepGroupId: null },
                { ordinal: 3, action: 'Empty', sourceSharedStepGroupId: '' },
                { ordinal: 4, action: 'Absent' },
            ],
        }) as { steps: Array<Record<string, unknown>> };

        expect(detail.steps[0]?.sharedStep).toEqual({ id: 'g-1' });
        for (const step of detail.steps.slice(1)) expect(step).not.toHaveProperty('sharedStep');
    });
});
