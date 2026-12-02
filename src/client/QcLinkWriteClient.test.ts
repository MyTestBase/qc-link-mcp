import { describe, it, expect, afterEach, vi } from 'vitest';
import { QcLinkClient } from './QcLinkClient.js';
import { QcLinkWriteClient } from './QcLinkWriteClient.js';

/**
 * FR-1 / FR-6 (feature 128) — the write client: the read-token guard, one attempt per write, and
 * refusals that name what QC-Link said.
 */
const CONFIG = { apiUrl: 'http://qc.local/api/v1', token: 'qclp_secret_value' };
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

afterEach(() => vi.unstubAllGlobals());

describe('FR-6: QcLinkWriteClient', () => {
    it('[FR-6] AC-6.4: offers post, put and exactly one allowlisted delete — nothing else that removes', () => {
        const surface = new Set(Object.getOwnPropertyNames(QcLinkWriteClient.prototype));

        expect(surface.has('post')).toBe(true);
        expect(surface.has('put')).toBe(true);
        expect(surface.has('delete')).toBe(true);
        for (const method of ['patch', 'remove', 'destroy', 'purge']) expect(surface.has(method), method).toBe(false);
    });

    it('[FR-6] the read client is still structurally read-only', () => {
        const surface = new Set(Object.getOwnPropertyNames(QcLinkClient.prototype));
        for (const method of ['post', 'put', 'patch', 'delete']) expect(surface.has(method), method).toBe(false);
    });

    it('[FR-1] AC-1.3: a read token is refused before any request is built', async () => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read' } });

        const result = await client.post('/projects/p1/test-cycles', { name: 'x' });

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('token_read_only');
    });

    it('[FR-6] sends the body as JSON with the bearer token, and the method asked for', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(201, { id: 'c1' }));
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.put('/projects/p1/test-cases/tc1', { title: 'New' });

        const [url, init] = fetcher.mock.calls[0] as [URL, RequestInit];
        expect(String(url)).toBe('http://qc.local/api/v1/projects/p1/test-cases/tc1');
        expect(init.method).toBe('PUT');
        expect(init.body).toBe('{"title":"New"}');
        expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
        expect(result.ok).toBe(true);
    });

    it('[FR-6] AC-6.3: a 429 on a write is reported once and never retried', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(429, { message: 'slow down' }, { 'retry-after': '1' }));
        vi.stubGlobal('fetch', fetcher);
        const sleep = vi.fn().mockResolvedValue(undefined);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' }, sleep });

        const result = await client.post('/projects/p1/test-cycles', {});

        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('rate_limited');
    });

    it('[FR-6] AC-6.3: a dropped connection says the write may or may not have been applied', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.post('/projects/p1/test-cycles', {});

        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.message).toContain('may or may not have been applied');
    });

    it('[FR-6] AC-6.1: a 400 names the fields QC-Link rejected and says nothing was changed', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(json(400, { message: 'Validation failed', code: 'VALIDATION_ERROR', errors: [{ path: 'priority', msg: 'Invalid priority' }] }))
        );
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.post('/projects/p1/test-cases', {});

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.failure.kind).toBe('invalid_request');
            expect(result.failure.message).toContain('priority: Invalid priority');
            expect(result.failure.message).toContain('Nothing was changed');
        }
    });

    it('[FR-6] AC-6.5: the token never appears in a failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(403, { message: 'no', code: 'TOKEN_READ_ONLY' })));
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.post('/projects/p1/test-cycles', {});

        expect(JSON.stringify(result)).not.toContain('qclp_secret_value');
    });

    it('[FR-6] a path that escapes the API root is refused locally', async () => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.post('https://evil.example/steal', {});

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
    });
});

const GROUP = '11111111-2222-4333-8444-555555555555';

describe('FR-4: QcLinkWriteClient.delete (feature 135) — one allowlisted path', () => {
    it('[FR-4] sends DELETE once for a shared step group path, with the bearer token', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(200, { success: true }));
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.delete(`/projects/p1/shared-steps/${GROUP}`);

        expect(result.ok).toBe(true);
        expect(fetcher).toHaveBeenCalledTimes(1);
        const [url, init] = fetcher.mock.calls[0] as [URL, RequestInit];
        expect(String(url)).toBe(`http://qc.local/api/v1/projects/p1/shared-steps/${GROUP}`);
        expect(init.method).toBe('DELETE');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer qclp_secret_value');
        expect(init.body).toBeUndefined();
    });

    it.each([
        '/projects/p1/test-cases/tc-1',
        '/projects/p1/shared-steps',
        `/projects/p1/shared-steps/${GROUP}/usage`,
        `/projects/p1/shared-steps/${GROUP}?force=1`,
        '/projects/p1/shared-steps/not-a-uuid',
        `/projects/../admin/shared-steps/${GROUP}`,
        `/projects/p1/x/../shared-steps/${GROUP}`,
        `https://evil.example/projects/p1/shared-steps/${GROUP}`,
        `//evil.example/projects/p1/shared-steps/${GROUP}`,
        '/projects/p1/test-folders/f1',
    ])('[FR-4] NFR-3: %s is refused locally as invalid_arguments and nothing is sent', async (path) => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.delete(path);

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('invalid_arguments');
    });

    it('[FR-4] NFR-3: the write guard runs first — a read token is refused as read-only before the path is judged', async () => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read' } });

        const result = await client.delete(`/projects/p1/shared-steps/${GROUP}`);

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('token_read_only');
    });

    it('[FR-4] NFR-3: a 429 on a delete is reported once and never retried', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(429, { message: 'slow down' }, { 'retry-after': '1' }));
        vi.stubGlobal('fetch', fetcher);
        const sleep = vi.fn().mockResolvedValue(undefined);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' }, sleep });

        const result = await client.delete(`/projects/p1/shared-steps/${GROUP}`);

        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('rate_limited');
    });

    it('[FR-4] a 403 on a delete is shown as received, not retried, and a dropped connection says the outcome is unknown', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(403, { message: 'no' }));
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });
        const refused = await client.delete(`/projects/p1/shared-steps/${GROUP}`);
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(refused.ok).toBe(false);
        if (!refused.ok) expect(refused.failure.kind).toBe('refused');

        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));
        const dropped = await client.delete(`/projects/p1/shared-steps/${GROUP}`);
        expect(dropped.ok).toBe(false);
        if (!dropped.ok) expect(dropped.failure.message).toContain('may or may not have been applied');
    });

    it('[FR-4] a 409 SHARED_STEP_IN_USE keeps its code and QC-Link\'s own sentence', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { message: 'This shared step group is referenced by 3 test case(s) and cannot be deleted.', code: 'SHARED_STEP_IN_USE' })));
        const client = new QcLinkWriteClient(CONFIG, '2.21', { facts: { permission: 'read_write' } });

        const result = await client.delete(`/projects/p1/shared-steps/${GROUP}`);

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.failure.code).toBe('SHARED_STEP_IN_USE');
            expect(result.failure.message).toContain('referenced by 3 test case(s)');
        }
    });

    it('[NFR-3] the read client still has no delete', () => {
        expect(new Set(Object.getOwnPropertyNames(QcLinkClient.prototype)).has('delete')).toBe(false);
    });
});

describe('FR-9 (feature 129): the coded 409s reach the answer from a real response body', () => {
    it('[FR-9] AC-9.1: a 409 CYCLE_AUTOMATION_IN_PROGRESS with context.runningBatches carries the count into the message', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { message: '3 automation runs are still going for this test cycle. Wait for them to finish, then close the cycle.', code: 'CYCLE_AUTOMATION_IN_PROGRESS', context: { runningBatches: 3 } })));
        const client = new QcLinkWriteClient(CONFIG, '2.22', { facts: { permission: 'read_write' } });

        const result = await client.put('/projects/p1/test-cycles/cy-1', { status: 'closed' });

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.failure.code).toBe('CYCLE_AUTOMATION_IN_PROGRESS');
            expect(result.failure.message).toContain('QC-Link counts 3 automation runs');
        }
    });

    it('[FR-9] AC-9.2: a 409 CYCLE_CLOSED keeps its code; the request is sent once and never repeated', async () => {
        const fetchMock = vi.fn().mockResolvedValue(json(409, { message: 'This test cycle is closed and can no longer be changed.', code: 'CYCLE_CLOSED' }));
        vi.stubGlobal('fetch', fetchMock);
        const client = new QcLinkWriteClient(CONFIG, '2.22', { facts: { permission: 'read_write' } });

        const result = await client.put('/projects/p1/test-cycles/cy-1', { name: 'x' });

        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.code).toBe('CYCLE_CLOSED');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

const CASE = '5a1c2f3e-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const LINK = 'd6f55468-973f-4fea-8b48-0e801d968769';
const LINK_PATH = `/projects/p1/test-cases/${CASE}/automation-links/${LINK}`;

describe('FR-3: QcLinkWriteClient.delete (feature 136) — one automation link of one case', () => {
    it('[FR-3] AC-3.3: sends DELETE once for the automation-link path of one case, with the bearer token and no body', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(200, { success: true, data: null }));
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.25', { facts: { permission: 'read_write' } });

        const result = await client.delete(LINK_PATH);

        expect(result.ok).toBe(true);
        expect(fetcher).toHaveBeenCalledTimes(1);
        const [url, init] = fetcher.mock.calls[0] as [URL, RequestInit];
        expect(String(url)).toBe(`http://qc.local/api/v1${LINK_PATH}`);
        expect(init.method).toBe('DELETE');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer qclp_secret_value');
        expect(init.body).toBeUndefined();
    });

    it.each([
        `/projects/p1/test-cases/${CASE}`,
        `/projects/p1/test-cases/${CASE}/automation-links`,
        `/projects/p1/test-cases/${CASE}/automation-links/`,
        `/projects/p1/test-cases/${CASE}/automation-links/${LINK}/extra`,
        `/projects/p1/test-cases/${CASE}/automation-links/${LINK}?all=1`,
        `/projects/p1/test-cases/${CASE}/automation-links/not-a-uuid`,
        `/projects/p1/test-cases/not-a-uuid/automation-links/${LINK}`,
        `/projects/p1/automation/links/${LINK}`,
        `/projects/p1/automation/repositories/${LINK}`,
        `/projects/p1/test-cases/${CASE}/automation-link/${LINK}`,
        `/projects/../admin/test-cases/${CASE}/automation-links/${LINK}`,
        `/projects/p1/x/../test-cases/${CASE}/automation-links/${LINK}`,
        `https://evil.example/projects/p1/test-cases/${CASE}/automation-links/${LINK}`,
        `//evil.example/projects/p1/test-cases/${CASE}/automation-links/${LINK}`,
    ])('[FR-3] AC-3.3: %s is refused locally as invalid_arguments and nothing is sent', async (path) => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.25', { facts: { permission: 'read_write' } });

        const result = await client.delete(path);

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('invalid_arguments');
    });

    it('[FR-3] AC-3.4: the write guard runs first — a read token is refused as read-only', async () => {
        const fetcher = vi.fn();
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.25', { facts: { permission: 'read' } });

        const result = await client.delete(LINK_PATH);

        expect(fetcher).not.toHaveBeenCalled();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.failure.kind).toBe('token_read_only');
    });

    it('[FR-3] a 429 is reported once and never retried; a 403 is shown as received', async () => {
        const fetcher = vi.fn().mockResolvedValue(json(429, { message: 'slow down' }, { 'retry-after': '1' }));
        vi.stubGlobal('fetch', fetcher);
        const client = new QcLinkWriteClient(CONFIG, '2.25', { facts: { permission: 'read_write' } });
        const limited = await client.delete(LINK_PATH);
        expect(limited.ok).toBe(false);
        expect(fetcher).toHaveBeenCalledTimes(1);

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(403, { message: 'Insufficient permissions' })));
        const denied = await client.delete(LINK_PATH);
        expect(denied.ok).toBe(false);
        if (!denied.ok) expect(denied.failure.kind).toBe('refused');
    });
});
