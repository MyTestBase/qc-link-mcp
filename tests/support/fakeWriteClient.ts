import type { QcLinkWriteClient } from '../../src/client/QcLinkWriteClient.js';
import { supportsFeature, type ContractFeature } from '../../src/client/version.js';
import type { QcLinkResult } from '../../src/client/errors.js';
import { DEFAULT_TEST_CONTRACT, type RecordedCall } from './fakeClient.js';

/**
 * A stand-in `QcLinkWriteClient` for unit tests of the write tools (feature 128).
 *
 * Reads answer by path from `reads`; writes answer by `"POST <path>"` / `"PUT <path>"` from `writes`
 * and are recorded **with their bodies**, so a test asserts both what a tool told the user and what
 * it actually sent to QC-Link. An unexpected request is a test failure, not a silent success.
 */
export interface RecordedWrite {
    readonly method: 'POST' | 'PUT' | 'DELETE';
    readonly path: string;
    readonly body: unknown;
}

export interface FakeWriteClient {
    readonly client: QcLinkWriteClient;
    readonly reads: RecordedCall[];
    readonly writes: RecordedWrite[];
}

export const fakeWriteClient = (
    reads: Record<string, QcLinkResult<unknown>>,
    writes: Record<string, QcLinkResult<unknown> | ((body: unknown, callNumber: number) => QcLinkResult<unknown>)>,
    contractVersion: string = DEFAULT_TEST_CONTRACT
): FakeWriteClient => {
    const readCalls: RecordedCall[] = [];
    const writeCalls: RecordedWrite[] = [];
    const get = async (path: string, query?: Record<string, string | number | undefined>): Promise<QcLinkResult<unknown>> => {
        readCalls.push({ path, query: query ?? {} });
        const answer = reads[path];
        if (!answer) throw new Error(`fakeWriteClient: unexpected GET ${path}`);
        return answer;
    };
    const send =
        (method: 'POST' | 'PUT' | 'DELETE') =>
        async (path: string, body?: unknown): Promise<QcLinkResult<unknown>> => {
            writeCalls.push({ method, path, body });
            const answer = writes[`${method} ${path}`];
            if (!answer) throw new Error(`fakeWriteClient: unexpected ${method} ${path}`);
            if (typeof answer === 'function') {
                return answer(body, writeCalls.filter((call) => call.method === method && call.path === path).length);
            }
            return answer;
        };
    const supports = (feature: ContractFeature): boolean => supportsFeature(contractVersion, feature);
    return {
        client: { get, post: send('POST'), put: send('PUT'), delete: send('DELETE'), supports, address: 'http://qc.local/api/v1' } as unknown as QcLinkWriteClient,
        reads: readCalls,
        writes: writeCalls,
    };
};
