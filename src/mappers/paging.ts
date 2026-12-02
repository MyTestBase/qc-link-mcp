/**
 * Bounded collections — feature 106, FR-10 / NFR-2.
 *
 * A model's context is the scarce resource here. A tool that returns every test case in a real
 * project does not merely waste tokens: it pushes out the conversation that made the request, and
 * the assistant then answers worse than if it had asked for less. So **every collection is bounded
 * by default and explicitly continuable** — the caller is always told there is more, and how to ask.
 *
 * The other half is shape. Collection entries are summaries; the full entity comes only from reading
 * one by id (AC-10.3). Returning full entities in a list is how a "bounded" response still blows the
 * budget.
 */

/** Deliberately modest. Twenty-five cases is a readable answer; two hundred is a data dump. */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** NFR-2's bound, applied to what a tool actually returns. */
export const MAX_RESPONSE_CHARS = 25_000;

export interface PageRequest {
    readonly page: number;
    readonly pageSize: number;
}

export interface Page<T> {
    readonly items: readonly T[];
    readonly page: number;
    readonly pageSize: number;
    readonly total: number;
    readonly hasMore: boolean;
    /** Written for the model: what to do next, in words, not a cursor it has to invent. */
    readonly more: string;
}

/**
 * Normalise a caller-supplied page request.
 *
 * Arguments come from a language model, so they are treated as not merely malformed but invented
 * (hard rule 8). Out-of-range values are **clamped rather than refused**: a model that asks for 500
 * results should get the first 100 with a note, not an error it will retry differently.
 */
export const normalisePageRequest = (page?: number, pageSize?: number): PageRequest => {
    const safePage = Number.isFinite(page) && (page as number) >= 1 ? Math.floor(page as number) : 1;
    const requested =
        Number.isFinite(pageSize) && (pageSize as number) >= 1
            ? Math.floor(pageSize as number)
            : DEFAULT_PAGE_SIZE;
    return { page: safePage, pageSize: Math.min(requested, MAX_PAGE_SIZE) };
};

export const buildPage = <T>(
    items: readonly T[],
    total: number,
    request: PageRequest
): Page<T> => {
    const hasMore = request.page * request.pageSize < total;
    return {
        items,
        page: request.page,
        pageSize: request.pageSize,
        total,
        hasMore,
        more: hasMore
            ? `Showing ${items.length} of ${total}. Ask for page ${request.page + 1} to see more.`
            : items.length === 0 && total === 0
              ? 'No matching items. This is an empty result, not a refusal — the query succeeded.'
              : `Showing all ${total}.`,
    };
};

/**
 * Last-resort guard for NFR-2.
 *
 * Paging bounds the number of items; it does not bound their size, and one project's test cases can
 * be far wordier than another's. This truncates the rendered result and **says so**, because a
 * silently truncated answer is one a model will treat as complete.
 */
export const boundResponse = (rendered: string): string => {
    if (rendered.length <= MAX_RESPONSE_CHARS) return rendered;
    const keep = MAX_RESPONSE_CHARS - 200;
    return `${rendered.slice(0, keep)}\n\n[Response truncated at ${MAX_RESPONSE_CHARS} characters to fit the assistant's context. Narrow the query — by folder, status or search term — or ask for a smaller page.]`;
};
