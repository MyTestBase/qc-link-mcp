import { z } from 'zod';
import { boundResponse } from '../mappers/paging.js';
import { refusal, defineTool } from './types.js';

/**
 * FR-11 — the escape hatch.
 *
 * It exists so a QC-Link capability with no dedicated tool never blocks a user without a server
 * release (`BRD-INTEG-2` §2.6). It is also **the most dangerous tool in this server**, and is
 * constrained twice because a language model is precisely the caller that will try to widen it:
 *
 * 1. **There is no method argument.** It issues a read, always. A `method` parameter would turn the
 *    read surface into a write surface the moment a model guessed `POST` (AC-11.2, FC-MCP-55).
 * 2. **It takes a path, never a URL.** `QcLinkClient` rejects absolute URLs and anything escaping
 *    the configured API root, so this cannot be pointed at another host — which would send the
 *    user's QC-Link token somewhere else entirely (FC-MCP-57).
 *
 * Neither constraint is enforced by wording in the description. Both are enforced by the code, in
 * two different layers, because a description is advice and a model may ignore it.
 */
export const qcLinkRead = defineTool({
    name: 'qc_link_read',
    description:
        'Read part of QC-Link that the other tools do not cover, by path, when nothing else fits. This is a last resort — prefer a specific tool, which returns a shape designed to be read. It can only read; it cannot change anything.',
    schema: z.object({
        path: z
            .string()
            .min(1)
            .describe('A QC-Link path relative to the API root, such as /projects/<id>/milestones.'),
        query: z
            .record(z.string(), z.string())
            .optional()
            .describe('Optional query parameters as name/value pairs.'),
    }),
    run: async (client, args) => {
        const result = await client.get(args.path, args.query);
        if (!result.ok) return refusal(result.failure);
        return boundResponse(JSON.stringify(result.data, null, 2));
    },
});
