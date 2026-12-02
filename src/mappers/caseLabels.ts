/**
 * Labels as QC-Link stores them, and the source ID carried among them (128 TD-5, 131 TD-2).
 * Pure, so both the mappers and the tools can use it.
 */

/** The label that carries a case's source ID. */
export const SOURCE_PREFIX = 'source:';
export const sourceLabel = (sourceId: string): string => `${SOURCE_PREFIX}${sourceId}`;

/** A case's labels — QC-Link returns an array, older rows a comma-separated string. */
export const labelsOf = (raw: Record<string, unknown>): string[] => {
    if (Array.isArray(raw.labels)) return raw.labels.filter((l): l is string => typeof l === 'string');
    if (typeof raw.labels === 'string') return raw.labels.split(',').map((l) => l.trim()).filter(Boolean);
    return [];
};

/** The source ID a case carries, if any. A case holding two source labels is read by its first. */
export const sourceIdOf = (labels: readonly string[]): string | undefined => {
    const label = labels.find((l) => l.startsWith(SOURCE_PREFIX));
    return label === undefined ? undefined : label.slice(SOURCE_PREFIX.length);
};

/** Every label except the source label — that one is shown as `sourceId`. */
export const plainLabels = (labels: readonly string[]): string[] => labels.filter((l) => !l.startsWith(SOURCE_PREFIX));
