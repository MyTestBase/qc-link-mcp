import { z } from 'zod';
import { describeFeature } from '../client/version.js';
import { unwrap } from '../mappers/entities.js';
import { unsupported } from './helpers.js';
import { defineTool, defineWriteTool, refusal } from './types.js';

/**
 * Feature 151 — public cycle-report share links (backend feature 151, API contract 2.51).
 *
 * `create_cycle_report_share` makes a link and hands back its full address **once**: QC-Link keeps only a hash of the
 * secret, so it can never show it again (backend AC-2.5), and neither can this server (NFR-1). `list_cycle_report_shares`
 * lists a cycle's links through an allow-list, so a stray `token`, `tokenHash` or `snapshot` field is dropped.
 *
 * Revoking a link and the company opt-in switch are deliberately absent (spec 151 section 2).
 */

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const LINK_PATH = '/shared/cycle-report#';

const sharesPath = (projectId: string, cycleId: string): string =>
    `/projects/${encodeURIComponent(projectId)}/test-cycles/${encodeURIComponent(cycleId)}/report-shares`;

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

type Include = Record<'failureMessages' | 'notes' | 'people' | 'buildDetails', boolean>;

const includeOf = (value: unknown): Include => {
    const include = record(value);
    return {
        failureMessages: include.failureMessages === true,
        notes: include.notes === true,
        people: include.people === true,
        buildDetails: include.buildDetails === true,
    };
};

const shows = (include: Include): string => {
    const on = (Object.keys(include) as (keyof Include)[]).filter((key) => include[key]);
    return on.length === 0
        ? 'nothing extra (failure messages, notes, people and build details are hidden)'
        : `shows ${on.join(', ')}; everything else extra is hidden`;
};

export const createCycleReportShare = defineWriteTool({
    name: 'create_cycle_report_share',
    description:
        "CHANGES QC-LINK: create a public, read-only link to a snapshot of a test cycle's results, so someone without a QC-Link account can read it. Use when the user asks for a shareable or public link to a cycle's results or report. The answer gives the full address ONCE (QC-Link cannot show it again); give it to the user exactly as returned and remind them that anyone holding it can read the snapshot until it expires. By default the link expires in 30 days and hides failure messages, notes, people and build details; set include only when the user asks to show them. Needs the Tester role and a company that has turned public reports on (a Company Admin does that in QC-Link settings; this tool cannot). To see a cycle's existing links use list_cycle_report_shares; revoking a link is done in the QC-Link web app.",
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1).describe('The test cycle to share.'),
        expiresInDays: z
            .number()
            .int()
            .min(1)
            .max(90)
            .optional()
            .describe("Days until the link stops working, 1 to 90. Leave out for QC-Link's default of 30."),
        include: z
            .object({
                failureMessages: z.boolean().optional().describe('Show the failure message of failed cases.'),
                notes: z.boolean().optional().describe('Show result notes.'),
                people: z.boolean().optional().describe('Show who ran and who is assigned.'),
                buildDetails: z.boolean().optional().describe('Show build details.'),
            })
            .strict()
            .optional()
            .describe('What to reveal beyond the defaults. Leave out to reveal nothing extra.'),
    }),
    run: async (client, args) => {
        if (!client.supports('cycleReportShares')) {
            return unsupported(`${describeFeature('cycleReportShares')}. Nothing was sent.`);
        }

        // Only what the user chose is sent: QC-Link's own defaults (30 days, everything hidden) apply to the rest.
        const body: Record<string, unknown> = {};
        if (args.expiresInDays !== undefined) body.expiresInDays = args.expiresInDays;
        if (args.include && Object.keys(args.include).length > 0) body.include = args.include;

        const created = await client.post(sharesPath(args.projectId, args.cycleId), body);
        if (!created.ok) {
            // Spec 151 AC-2.6: when the outcome is unknown (the request may have been applied), say a public link may exist.
            const unknown = ['server_error', 'unavailable', 'malformed_response'].includes(created.failure.kind);
            return refusal(
                unknown
                    ? {
                          kind: created.failure.kind,
                          // A 5xx message ends "try again later", which contradicts the advice below, so it is replaced; the
                          // connection and unreadable-answer messages name the address to check and are kept.
                          message: `${created.failure.kind === 'server_error' ? 'QC-Link answered with a server error and did not confirm whether the link was made.' : created.failure.message} A public link may have been created: check with list_cycle_report_shares before asking again, because each call makes a new link. Do not repeat this call until you have checked.`,
                      }
                    : created.failure
            );
        }

        const data = record(unwrap<unknown>(created.data));
        const share = record(data.share);
        const token = text(data.token);
        if (!token || !TOKEN_SHAPE.test(token)) {
            return refusal({
                kind: 'unexpected_answer',
                message:
                    'QC-Link answered without a usable link secret. A link may have been created: check with list_cycle_report_shares before trying again, because each call makes a new link.',
            });
        }

        const include = includeOf(share.include);
        const origin = client.webOrigin;
        const link = origin ? `${origin}${LINK_PATH}${token}` : undefined;

        return JSON.stringify(
            {
                created: true,
                ...(link
                    ? { link }
                    : {
                          linkSecret: token,
                          note: `The address of the QC-Link web app is not known to this server. The link is <QC-Link web address>${LINK_PATH}<linkSecret>.`,
                      }),
                expiresAt: text(share.expiresAt),
                visibility: shows(include),
                include,
                share: { id: text(share.id), status: text(share.status), tokenLast4: text(share.tokenLast4) },
                reminder:
                    'Anyone who holds this link can read the cycle snapshot until it expires. QC-Link cannot show the address again, so give it to the user now. Revoke it in the QC-Link web app if it is shared by mistake.',
            },
            null,
            2
        );
    },
});

export const listCycleReportShares = defineTool({
    name: 'list_cycle_report_shares',
    description:
        "List the public report links a test cycle has: each link's state (active, expired or revoked), who made it, when it expires, what it shows, how many times it was viewed and the last four characters of its secret. Never returns a link address (QC-Link does not keep it). Needs the Tester role on the project. Use when the user asks which public links a cycle has or whether one was viewed. To make a link use create_cycle_report_share.",
    schema: z.object({
        projectId: z.string().min(1),
        cycleId: z.string().min(1).describe('The test cycle whose links to list.'),
    }),
    run: async (client, args) => {
        if (!client.supports('cycleReportShares')) {
            return unsupported(`${describeFeature('cycleReportShares')}. Nothing was sent.`);
        }
        const listed = await client.get(sharesPath(args.projectId, args.cycleId));
        if (!listed.ok) return refusal(listed.failure);

        const data = record(unwrap<unknown>(listed.data));
        const rows = Array.isArray(data.shares) ? data.shares : [];
        const sharingEnabled = data.sharingEnabled === true;

        // An allow-list, so a `token`, `tokenHash` or `snapshot` field that ever appeared is dropped (NFR-1).
        const shares = rows.map((row) => {
            const item = record(row);
            const by = record(item.createdBy);
            return {
                id: text(item.id),
                status: text(item.status),
                createdBy: text(by.name) ?? text(by.id),
                createdAt: text(item.createdAt),
                expiresAt: text(item.expiresAt),
                revokedAt: text(item.revokedAt) ?? null,
                shows: shows(includeOf(item.include)),
                viewCount: typeof item.viewCount === 'number' ? item.viewCount : 0,
                lastViewedAt: text(item.lastViewedAt) ?? null,
                tokenLast4: text(item.tokenLast4),
            };
        });

        return JSON.stringify(
            {
                sharingEnabled,
                count: shares.length,
                shares,
                ...(sharingEnabled
                    ? {}
                    : {
                          note: 'Public reports are turned off for this company, so no new link can be made until a Company Admin turns them on in QC-Link settings. Existing links are listed above.',
                      }),
            },
            null,
            2
        );
    },
});
