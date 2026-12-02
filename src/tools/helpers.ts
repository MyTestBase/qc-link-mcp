import type { QcLinkClient } from '../client/QcLinkClient.js';
import type { QcLinkResult } from '../client/errors.js';
import { boundResponse, buildPage, normalisePageRequest } from '../mappers/paging.js';
import { unwrap, unwrapCollection } from '../mappers/entities.js';
import { refusal, type ToolOutput, type ToolRefusal } from './types.js';

/**
 * Shared tool plumbing (feature 106).
 *
 * Every tool renders through here, which is what makes hard rule 5 hold in practice: there is one
 * place that turns a client result into tool output, and it cannot turn a failure into an empty
 * collection because `isFailure` short-circuits before any rendering happens.
 */

const render = (value: unknown): string => boundResponse(JSON.stringify(value, null, 2));

/** Render a single entity, or the refusal that stopped it being read. */
export const renderOne = <T>(result: QcLinkResult<unknown>, map: (raw: unknown) => T): ToolOutput => {
    // The discriminant is checked directly rather than through a helper, so the success branch
    // narrows and `.data` is reachable. This is also the single place a failure becomes output.
    if (!result.ok) return refusal(result.failure);
    return render(map(unwrap(result.data)));
};

/** Render a bounded collection, or the refusal that stopped it being read. */
export const renderPage = <T>(
    result: QcLinkResult<unknown>,
    map: (raw: unknown) => T,
    page?: number | undefined,
    pageSize?: number
): ToolOutput => {
    if (!result.ok) return refusal(result.failure);
    const request = normalisePageRequest(page, pageSize);
    const { items, total } = unwrapCollection(result.data);
    return render(buildPage(items.map(map), total, request));
};

/**
 * Render a bounded page of a collection that QC-Link returns **whole**.
 *
 * Some QC-Link lists take no paging at all — the folder tree, the orphan-requirement list, a cycle's
 * executions — and silently ignore `page` and `limit`. Passing them through would make every page the
 * same full list, and "ask for page 2" would hand back page 1 again. So for those the slice is taken
 * here, over the complete list QC-Link already sent; nothing extra is fetched.
 */
export const renderLocalPage = <T>(
    result: QcLinkResult<unknown>,
    map: (raw: unknown) => T,
    page?: number | undefined,
    pageSize?: number | undefined
): ToolOutput => {
    if (!result.ok) return refusal(result.failure);
    const request = normalisePageRequest(page, pageSize);
    const { items, total } = unwrapCollection(result.data);
    const start = (request.page - 1) * request.pageSize;
    return render(buildPage(items.slice(start, start + request.pageSize).map(map), total, request));
};

/**
 * Say that QC-Link cannot do what was asked, without asking it.
 *
 * Used where sending the request would get a confident wrong answer back — a filter QC-Link ignores
 * returns the unfiltered list, which a model would then report as the filtered one. Rendered through
 * `refusal`, so it can never be read as an empty result, and reaches the caller with `isError: true`
 * (hard rule 5).
 */
export const unsupported = (message: string): ToolRefusal => refusal({ kind: 'unsupported', message });

/**
 * Ask QC-Link for a page of a collection.
 *
 * QC-Link's own list endpoints take `page` and `limit`, so paging is pushed down to the server
 * rather than fetched-then-sliced here. Fetching everything and slicing locally would defeat the
 * point of NFR-2 on exactly the large projects it exists for.
 */
export const getPaged = async (
    client: QcLinkClient,
    path: string,
    page: number | undefined,
    pageSize: number | undefined,
    extra: Record<string, string | number | undefined> = {}
): Promise<QcLinkResult<unknown>> => {
    const request = normalisePageRequest(page, pageSize);
    return client.get(path, { page: request.page, limit: request.pageSize, ...extra });
};
