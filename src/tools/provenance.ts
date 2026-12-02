import { z } from 'zod';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import { describeFeature } from '../client/version.js';
import { unsupported } from './helpers.js';
import type { ToolRefusal } from './types.js';

/**
 * The six provenance values a case carries about the document it came from (feature 135 FR-8, contract 2.25).
 *
 * The argument names are the ones `contracts/case-tool-changes.md` fixes (`sourceDocumentPath`, `area`, `surface`,
 * `declaredStatus`, `rationale`, `blockedBy`); QC-Link's wire names are `sourceDocumentPath`, `sourceArea`,
 * `sourceSurface`, `sourceDeclaredStatus`, `sourceRationale`, `sourceBlockedBy` (backend `testCaseProvenance.ts`),
 * and QC-Link's own names are what `get_test_case`, `changed` and `changes` show. Limits are the backend's, in
 * characters after trim. Absent leaves the stored value, `null` clears it, a blank value is refused.
 */
export const PROVENANCE = {
    sourceDocumentPath: { wire: 'sourceDocumentPath', max: 1000, text: 'The document the case came from, such as docs/poa/ledger.md (at most 1000 characters).' },
    area: { wire: 'sourceArea', max: 200, text: 'The product area, such as POA (at most 200 characters).' },
    surface: { wire: 'sourceSurface', max: 200, text: 'The surface, such as web or api (at most 200 characters).' },
    declaredStatus: { wire: 'sourceDeclaredStatus', max: 200, text: 'The status the source declares, such as automated (at most 200 characters).' },
    rationale: { wire: 'sourceRationale', max: 5000, text: 'Why the case is in its declared status (at most 5000 characters).' },
    blockedBy: { wire: 'sourceBlockedBy', max: 500, text: 'What blocks the case (at most 500 characters).' },
} as const;

export type ProvenanceArg = keyof typeof PROVENANCE;
export const PROVENANCE_ARGS = Object.keys(PROVENANCE) as ProvenanceArg[];
export type ProvenanceValues = { [K in ProvenanceArg]?: string | null | undefined };

const note = ' Needs QC-Link API contract 2.25 or newer. Leave it out to keep the stored value; null clears it.';

const strict = (arg: ProvenanceArg): z.ZodOptional<z.ZodNullable<z.ZodString>> =>
    z
        .string()
        .trim()
        .min(1, `${arg} must not be empty; send null to clear it`)
        .max(PROVENANCE[arg].max, `${arg} must be at most ${PROVENANCE[arg].max} characters`)
        .nullable()
        .optional();

/** Argument schemas for `create_test_case` and `update_test_case`: a blank or over-long value is refused before any request. */
export const provenanceFields = {
    sourceDocumentPath: strict('sourceDocumentPath').describe(PROVENANCE.sourceDocumentPath.text + note),
    area: strict('area').describe(PROVENANCE.area.text + note),
    surface: strict('surface').describe(PROVENANCE.surface.text + note),
    declaredStatus: strict('declaredStatus').describe(PROVENANCE.declaredStatus.text + note),
    rationale: strict('rationale').describe(PROVENANCE.rationale.text + note),
    blockedBy: strict('blockedBy').describe(PROVENANCE.blockedBy.text + note),
};

/**
 * Argument schemas for a `sync_test_cases` case. Only the type is judged at the boundary: a blank or over-long value
 * must fail **that case** and name the field (AC-8.3), which QC-Link does, rather than refuse the other 199.
 */
const loose = (): z.ZodOptional<z.ZodNullable<z.ZodString>> => z.string().max(20000).nullable().optional();
export const syncProvenanceFields = {
    sourceDocumentPath: loose().describe(PROVENANCE.sourceDocumentPath.text + note),
    area: loose().describe(PROVENANCE.area.text + note),
    surface: loose().describe(PROVENANCE.surface.text + note),
    declaredStatus: loose().describe(PROVENANCE.declaredStatus.text + note),
    rationale: loose().describe(PROVENANCE.rationale.text + note),
    blockedBy: loose().describe(PROVENANCE.blockedBy.text + note),
};

/** The provenance arguments a call names (null counts: it is a clear). */
export const provenanceGiven = (args: ProvenanceValues): ProvenanceArg[] => PROVENANCE_ARGS.filter((arg) => args[arg] !== undefined);

/** The wire body fields for the arguments given. `omitNull` drops a clear (a create has nothing to clear). */
export const provenanceWire = (args: ProvenanceValues, omitNull = false): Record<string, string | null> => {
    const body: Record<string, string | null> = {};
    for (const arg of provenanceGiven(args)) {
        const value = args[arg];
        if (value === undefined || (value === null && omitNull)) continue;
        body[PROVENANCE[arg].wire] = value;
    }
    return body;
};

/** Below 2.25 a provenance argument is refused by name, never ignored (FR-12). `where` names a case in a batch. */
export const refuseProvenanceBelow = (client: QcLinkClient, given: readonly ProvenanceArg[], where = ''): ToolRefusal | undefined => {
    if (given.length === 0 || client.supports('caseProvenance')) return undefined;
    return unsupported(
        `This QC-Link cannot store where a case came from (${given.join(', ')}${where}; ${describeFeature('caseProvenance')}). Leave those arguments out. Nothing was sent.`
    );
};

/** The stored provenance of a raw case, `null` where unset, under QC-Link's names. */
export const provenanceOf = (raw: Record<string, unknown>): Record<string, string | null> =>
    Object.fromEntries(PROVENANCE_ARGS.map((arg) => [PROVENANCE[arg].wire, typeof raw[PROVENANCE[arg].wire] === 'string' ? (raw[PROVENANCE[arg].wire] as string) : null]));
