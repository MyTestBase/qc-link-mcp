import type { QcLinkClient } from '../../src/client/QcLinkClient.js';
import { classifyFailure, type QcLinkResult } from '../../src/client/errors.js';
import { isRefusal, type ToolOutput, type ToolRefusal } from '../../src/tools/types.js';
import { supportsFeature, type ContractFeature } from '../../src/client/version.js';

/**
 * A stand-in `QcLinkClient` for unit tests of the tool handlers.
 *
 * It answers by **path**, and records every call with its query, so a test can assert both what a
 * tool rendered and what it asked QC-Link for — the second is how AC-7.3 ("narrowed at QC-Link, not
 * fetched-then-filtered") is checked at all.
 *
 * The response bodies the tests feed it are copied from the shapes `qc-link-backend` actually sends
 * (each test file names the controller it mirrors). A fixture invented to suit the mapper would prove
 * only that the mapper agrees with itself.
 */
/** The contract the test doubles report by default: the last one before feature 134 (2.23/2.24 are passed explicitly). */
export const DEFAULT_TEST_CONTRACT = '2.22';

export interface RecordedCall {
    readonly path: string;
    readonly query: Record<string, string | number | undefined>;
}

export interface FakeClient {
    readonly client: QcLinkClient;
    readonly calls: RecordedCall[];
}

export const ok = (data: unknown): QcLinkResult<unknown> => ({ ok: true, data });

export const refused = (status = 403, detail?: string): QcLinkResult<unknown> => ({
    ok: false,
    failure: classifyFailure(status, detail),
});

/**
 * @param contractVersion What the stand-in QC-Link reported at the handshake. Defaults to 2.22, the last
 *                        contract before feature 134 (so existing tests keep the old paths); pass an older one to test the fallback.
 */
export const fakeClient = (
    routes: Record<string, QcLinkResult<unknown>>,
    contractVersion: string = DEFAULT_TEST_CONTRACT
): FakeClient => {
    const calls: RecordedCall[] = [];
    const get = async (path: string, query?: Record<string, string | number | undefined>): Promise<QcLinkResult<unknown>> => {
        calls.push({ path, query: query ?? {} });
        const answer = routes[path];
        if (!answer) throw new Error(`fakeClient: unexpected request for ${path}`);
        return answer;
    };
    const supports = (feature: ContractFeature): boolean => supportsFeature(contractVersion, feature);
    return { client: { get, supports, address: 'http://qc.local/api/v1' } as unknown as QcLinkClient, calls };
};

/**
 * The rendered tool output, parsed — every success path in this server renders JSON.
 *
 * A refusal here is a test failure with the refusal's own text, not a JSON parse error about it.
 */
export const parse = <T = Record<string, unknown>>(output: ToolOutput): T => {
    if (isRefusal(output)) throw new Error(`expected data, got a refusal (${output.reason}): ${output.text}`);
    return JSON.parse(output) as T;
};

/** The tool output as a refusal — fails the test if the tool returned data instead. */
export const refusalOf = (output: ToolOutput): ToolRefusal => {
    if (!isRefusal(output)) throw new Error(`expected a refusal, got data: ${output.slice(0, 200)}`);
    return output;
};
