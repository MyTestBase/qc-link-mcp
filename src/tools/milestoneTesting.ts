import { z } from 'zod';
import { toMilestoneTesting } from '../mappers/history.js';
import { describeFeature } from '../client/version.js';
import { renderOne, unsupported } from './helpers.js';
import { defineTool } from './types.js';

/** Feature 144 FR-4 — what is being tested for a milestone. */
export const getMilestoneTesting = defineTool({
    name: 'get_milestone_testing',
    description:
        'Read what is being tested for a milestone: the plans whose own milestone it is, each with its headline counts (passed, failed, skipped, blocked, not run, completion), and the cycles linked to it directly, each with its counts. A milestone with nothing linked answers empty lists, not an error; one that does not exist (or is in another project or company) is refused as not found. Use for "what is being tested for milestone X". Find the milestone id with qc_link_read: /projects/<id>/milestones. Needs QC-Link API contract 2.42 or newer; refused by name on an older QC-Link.',
    schema: z.object({ projectId: z.string().min(1), milestoneId: z.string().min(1) }),
    run: async (client, args) => {
        if (!client.supports('milestoneTesting')) {
            return unsupported(`This QC-Link cannot report what is tested for a milestone (${describeFeature('milestoneTesting')}). List cycles with list_test_cycles and read their milestone.`);
        }
        return renderOne(await client.get(`/projects/${args.projectId}/milestones/${args.milestoneId}/testing`), toMilestoneTesting);
    },
});
