import { describe, it, expect } from 'vitest';
import { TOOL_REGISTRY, MAX_DEFAULT_TOOLS } from './registry.js';
import { QcLinkClient } from '../client/QcLinkClient.js';

/**
 * FR-9 and FR-14 as properties of the registry, not intentions.
 *
 * Every assertion here reads `TOOL_REGISTRY` itself. A hand-written list beside it would keep
 * passing while missing whatever is added next, which is the whole failure mode.
 */
describe('FR-9: the tool surface is bounded and task-shaped', () => {
    it('[FR-9] AC-9.1 / FC-MCP-34: the default surface is at most 22 tools (raised from 15 by feature 135, to 17 by feature 136, to 21 by feature 144, owner D-2, and to 22 by feature 151)', () => {
        expect(MAX_DEFAULT_TOOLS).toBe(22);
        expect(TOOL_REGISTRY.length).toBeLessThanOrEqual(MAX_DEFAULT_TOOLS);
    });

    it('[FR-1] NFR-1: get_shared_steps is a default read tool', () => {
        expect(TOOL_REGISTRY.map((tool) => tool.name)).toContain('get_shared_steps');
    });

    it('[136 FR-1] [136 NFR-3] list_automation_links is a default tool and the only automation read tool; coverage and gaps go through qc_link_read (D-2)', () => {
        expect(TOOL_REGISTRY).toHaveLength(22);
        const names = TOOL_REGISTRY.map((tool) => tool.name);
        expect(names).toContain('list_automation_links');
        expect(names.filter((name) => /automation|coverage|gaps/.test(name))).toEqual(['list_automation_links']);
        expect(names).toContain('qc_link_read');
    });

    it('[FR-9] the surface is not trivially small — the assertion above must mean something', () => {
        expect(TOOL_REGISTRY.length).toBeGreaterThan(8);
    });

    it('[FR-9] every tool name is unique', () => {
        const names = TOOL_REGISTRY.map((tool) => tool.name);

        expect(new Set(names).size).toBe(names.length);
    });

    it('[FR-9] AC-9.2 / FC-MCP-35: every tool describes the task it serves, at usable length', () => {
        for (const tool of TOOL_REGISTRY) {
            expect(tool.description.length).toBeGreaterThan(60);
            // "Use when…", "Start here…", "Prefer…" — the description has to help a model choose,
            // which is what AC-9.2 asks for beyond merely existing.
            expect(tool.description).toMatch(/use |prefer |start here/i);
        }
    });

    it('[FR-9] AC-9.3 / FC-MCP-36: no tool name or description mentions HTTP, a URL or an endpoint', () => {
        // A tool surface that talks about endpoints invites the model to reason about the API
        // instead of about the task, which is what task-shaping exists to prevent.
        const forbidden = /\b(GET|POST|PUT|PATCH|DELETE|endpoint|https?:\/\/|REST|api\/v\d)\b/i;
        for (const tool of TOOL_REGISTRY) {
            expect(tool.name, `${tool.name} name`).not.toMatch(forbidden);
            expect(tool.description, `${tool.name} description`).not.toMatch(forbidden);
        }
    });

    it('[FR-9] every tool validates its declared arguments by type, not just by name', () => {
        // Hard rule 8: arguments come from a model, so treat them as not merely malformed but
        // invented. The meaningful property is that a declared field rejects a wrong-typed value —
        // asserting that unknown keys are rejected would only be testing zod's strip behaviour.
        for (const tool of TOOL_REGISTRY) {
            const shape = (tool.schema as unknown as { shape?: Record<string, unknown> }).shape;
            expect(shape, `${tool.name} does not declare an object schema`).toBeDefined();

            for (const key of Object.keys(shape!)) {
                const parsed = tool.schema.safeParse({ [key]: { not: 'a scalar' } });
                expect(parsed.success, `${tool.name} accepted an object for ${key}`).toBe(false);
            }
        }
    });

    it('[FR-9] every tool rejects a non-object argument payload outright', () => {
        for (const tool of TOOL_REGISTRY) {
            expect(tool.schema.safeParse('not an object').success, tool.name).toBe(false);
            expect(tool.schema.safeParse(null).success, tool.name).toBe(false);
        }
    });

});

describe('FR-14: nothing in this surface can change QC-Link', () => {
    it('[FR-14] AC-14.1, AC-14.2 / FC-MCP-37, 38: the client exposes no state-changing method at all', () => {
        // The structural guarantee. A tool cannot write because there is nothing to write WITH —
        // QcLinkClient has `get` and nothing else, and the escape hatch is bound by the same client.
        const surface = new Set([
            ...Object.getOwnPropertyNames(QcLinkClient.prototype),
            ...Object.getOwnPropertyNames(new QcLinkClient({ apiUrl: 'http://x/api/v1', token: 't' })),
        ]);

        for (const method of ['post', 'put', 'patch', 'delete', 'head', 'request', 'send']) {
            expect(surface.has(method), `QcLinkClient gained a ${method}() — FR-14 is no longer structural`).toBe(false);
        }
        expect(surface.has('get')).toBe(true);
    });

    it('[FR-14] AC-11.2 / FC-MCP-55: the escape hatch takes no method argument', () => {
        const hatch = TOOL_REGISTRY.find((tool) => tool.name === 'qc_link_read');
        expect(hatch).toBeDefined();

        // A `method` parameter is the single change that would turn this read surface into a write
        // surface, so its absence is asserted rather than assumed.
        const withMethod = hatch!.schema.safeParse({ path: '/projects', method: 'POST' });
        const parsed = withMethod.success ? (withMethod.data as Record<string, unknown>) : {};
        expect(parsed.method).toBeUndefined();
    });
});
