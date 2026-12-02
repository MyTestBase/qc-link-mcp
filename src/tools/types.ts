import type { z, ZodRawShape } from 'zod';
import type { QcLinkClient } from '../client/QcLinkClient.js';
import type { QcLinkWriteClient } from '../client/QcLinkWriteClient.js';

/**
 * What a tool is — feature 106, FR-9 / FR-14.
 *
 * A tool declares a schema, maps arguments to a client call, and maps the result into something a
 * model reads well. **It never builds a URL** (CLAUDE.md: a tool that builds a URL has crossed a
 * boundary) — it asks the client for a path.
 *
 * `description` is part of the contract, not documentation. It is the text a model reads to choose
 * between this tool and its neighbours, so changing it changes which tool gets called (hard rule 9).
 */
export interface ToolDefinition {
    readonly name: string;
    /** What task this serves, and when to prefer it over a neighbour. Never mentions HTTP. */
    readonly description: string;
    /**
     * Declared as an object schema so `.shape` is typed: the MCP SDK takes the raw shape, and
     * reaching for it through an untyped cast erases the argument type all the way into the handler.
     */
    readonly schema: z.ZodObject<ZodRawShape>;
    /**
     * Args are erased to a record at the registry boundary. `defineTool` keeps the typed signature
     * for the author; the registry needs one shape it can iterate over, and `never` here makes the
     * registry unusable by its only caller.
     */
    readonly run: (client: QcLinkClient, args: Record<string, unknown>) => Promise<ToolOutput>;
}

/**
 * A refusal, as a tool returns it — feature 106, FR-2 (issue #17).
 *
 * A refusal is deliberately **not a string**. If it were, the server could not tell it from data, and
 * it would reach the MCP client as an ordinary result: the explanatory text would say "this is not an
 * empty result", but the protocol's own error flag — the one an MCP client acts on without reading
 * the prose — would say success. Giving it its own shape makes the server's `isError: true` a
 * consequence of the type rather than of every tool remembering.
 */
export interface ToolRefusal {
    readonly refused: true;
    /** The failure kind — `unauthenticated`, `refused`, `not_found`, `redirected`, `unsupported`, … */
    readonly reason: string;
    /** What the model reads: the reason, QC-Link's explanation, and that this is not an empty result. */
    readonly text: string;
}

/** What a tool produces: rendered data, or a refusal. */
export type ToolOutput = string | ToolRefusal;

export const isRefusal = (output: ToolOutput): output is ToolRefusal => typeof output !== 'string';

/**
 * Declare a tool, inferring its argument type from its schema.
 *
 * Writing the argument type by hand alongside the schema lets the two drift — and the schema is the
 * one a model actually sees, so the hand-written type would be the lie. This makes the schema the
 * single source.
 */
export const defineTool = <S extends z.ZodObject<ZodRawShape>>(definition: {
    name: string;
    description: string;
    schema: S;
    run: (client: QcLinkClient, args: z.infer<S>) => Promise<ToolOutput>;
}): ToolDefinition => definition as unknown as ToolDefinition;

/**
 * Turn a failure into a refusal for the model.
 *
 * Used by every tool, so a refusal always reaches the caller as an error — the server returns it
 * with `isError: true` — rather than as an absence (hard rule 5). The wording matters too: it must
 * not read like "no results", because a model may summarise the text and drop the flag.
 */
export const refusal = (failure: { kind: string; message: string }): ToolRefusal => ({
    refused: true,
    reason: failure.kind,
    text: `QC-Link did not return data for this request.\n\nReason: ${failure.kind}\n${failure.message}\n\nThis is not an empty result — do not report it as "no items found".`,
});

/**
 * A tool that changes QC-Link (feature 128). It receives the **write client**, which exists only for
 * a read-write token, so a write tool cannot be run against the read-only client by construction.
 * Kept apart from `ToolDefinition`: the read registry's tests assert nothing in it can write.
 */
export interface WriteToolDefinition {
    readonly name: string;
    readonly description: string;
    readonly schema: z.ZodObject<ZodRawShape>;
    readonly run: (client: QcLinkWriteClient, args: Record<string, unknown>) => Promise<ToolOutput>;
}

export const defineWriteTool = <S extends z.ZodObject<ZodRawShape>>(definition: {
    name: string;
    description: string;
    schema: S;
    run: (client: QcLinkWriteClient, args: z.infer<S>) => Promise<ToolOutput>;
}): WriteToolDefinition => definition as unknown as WriteToolDefinition;

/** An argument the caller got wrong, refused before any request is built (hard rule 8). */
export const invalidArguments = (message: string): ToolRefusal =>
    refusal({ kind: 'invalid_arguments', message });
