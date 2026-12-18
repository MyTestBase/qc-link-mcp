import { createRequire } from 'node:module';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { QcLinkClient } from './client/QcLinkClient.js';
import { QcLinkWriteClient } from './client/QcLinkWriteClient.js';
import { WRITE_TOOL_REGISTRY } from './tools/writeRegistry.js';
import { discover, resolveAddress, tokenPageFor, webOriginFor, STARTUP_TIMEOUT_MS } from './client/discovery.js';
import { introspect } from './client/introspection.js';
import { UNKNOWN_FACTS, type TokenFacts } from './client/tokenFacts.js';
import { checkContractVersion, supportsFeature } from './client/version.js';
import { buildReport, type FactsSource } from './report.js';
import { configureSourceRepo } from './tools/caseSupport.js';
import { loadConfig, describeConfig, ConfigError } from './config.js';
import { TOOL_REGISTRY } from './tools/registry.js';
import { isRefusal, type ToolOutput } from './tools/types.js';

/**
 * The stdio server — feature 106, FR-1 / FR-12.
 *
 * **Everything this process says to a human goes to stderr.** stdout is the MCP transport: a stray
 * `console.log` there corrupts the protocol stream and the client sees a parse error rather than
 * the message. That is why there is no logger here and every diagnostic is an explicit
 * `process.stderr.write`.
 *
 * **No port is opened, ever** (AC-1.3). `BRD-INTEG-2` §7.2 chose stdio and said nothing may assume a
 * network-reachable server exists; the absence of a listener is part of the contract, not an
 * implementation detail.
 */

/**
 * The version this server reports to the MCP client — `package.json`'s, read at runtime.
 *
 * Hardcoding it here let the two drift (the server said `0.1.0` while the package said `0.0.0`), and
 * a client reporting the wrong version makes "which release is that machine on?" unanswerable — the
 * one question gate 9 exists to answer. `../package.json` resolves from both `src/` and `dist/`, and
 * npm always ships `package.json`, so the path holds in a published install too.
 */
export const SERVER_VERSION: string = z
    .object({ version: z.string().min(1) })
    .parse(createRequire(import.meta.url)('../package.json')).version;

const say = (message: string): void => {
    process.stderr.write(`${message}\n`);
};

/**
 * Turn a tool's output into the MCP result the client receives.
 *
 * **A refusal is an error result** (`isError: true`), with its explanation kept as the content —
 * issue #17. Without the flag, an MCP client sees a refusal as a successful call whose text happens
 * to be prose, and any client or agent that branches on the flag rather than reading the text treats
 * "you may not see this" as an answer (hard rule 5). Data never carries the flag.
 */
export const toCallToolResult = (
    output: ToolOutput
): { content: Array<{ type: 'text'; text: string }>; isError?: true } =>
    isRefusal(output)
        ? { content: [{ type: 'text', text: output.text }], isError: true }
        : { content: [{ type: 'text', text: output }] };

export interface StartResult {
    readonly started: boolean;
    readonly reason?: string;
}

/**
 * Build the server and register the tool surface.
 *
 * Tools are registered from `TOOL_REGISTRY` by iteration, so the surface the client sees and the
 * surface the tests assert against are the same object. Registering them by hand here would let the
 * two drift, and the tests would be measuring the wrong thing.
 */
export const buildServer = (client: QcLinkClient, instructions?: string, writeClient?: QcLinkWriteClient): McpServer => {
    // `instructions` is how the assistant learns which QC-Link it is connected to and what the token
    // can do (124 TD-11) - a new tool would spend one of the registry's 15 slots on a fact.
    const server = new McpServer(
        { name: 'qc-link-mcp', version: SERVER_VERSION },
        instructions ? { instructions } : undefined
    );

    // A tool that throws would surface to the model as a transport error with no useful detail.
    // Failures are values here (the refusal taxonomy), so the only throws left are genuine bugs — and
    // those are still reported as content rather than lost.
    const guarded =
        (name: string, run: (args: Record<string, unknown>) => Promise<ToolOutput>) =>
        async (args: unknown): Promise<ReturnType<typeof toCallToolResult>> => {
            try {
                return toCallToolResult(await run(args as Record<string, unknown>));
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `The ${name} tool failed unexpectedly: ${detail}. This is a fault in qc-link-mcp, not a result about your data.`,
                        },
                    ],
                    isError: true,
                };
            }
        };

    for (const tool of TOOL_REGISTRY) {
        server.registerTool(
            tool.name,
            { description: tool.description, inputSchema: tool.schema.shape },
            guarded(tool.name, (args) => tool.run(client, args))
        );
    }

    // The write group exists only when a write client was built, which `start()` does only for a
    // read-write token (128 FR-1). A read token, or an unknown permission, never sees these.
    if (writeClient) {
        for (const tool of WRITE_TOOL_REGISTRY) {
            server.registerTool(
                tool.name,
                { description: tool.description, inputSchema: tool.schema.shape },
                guarded(tool.name, (args) => tool.run(writeClient, args))
            );
        }
    }

    return server;
};

/**
 * Start the server, refusing to serve when compatibility cannot be established.
 *
 * The order matters. Configuration is read first, because a missing variable is the likeliest
 * problem and the cheapest to report. The version handshake comes next and is **blocking**: a client
 * that serves tools against a QC-Link it may misread produces confidently wrong answers about test
 * coverage, which is worse than not starting (FR-12).
 */
export const start = async (): Promise<StartResult> => {
    let config;
    try {
        config = loadConfig();
    } catch (error) {
        const message = error instanceof ConfigError ? error.message : String(error);
        say(`qc-link-mcp cannot start: ${message}`);
        return { started: false, reason: message };
    }

    configureSourceRepo(config.sourceRepo);
    say(`qc-link-mcp starting — ${describeConfig(config)}`);

    // Discovery is best effort and never moves the origin requests go to (124 TD-2).
    const discoveryOrigin = new URL(config.apiUrl ?? config.qcLinkUrl ?? '').origin;
    const discovery = await discover(discoveryOrigin, STARTUP_TIMEOUT_MS);
    const address = resolveAddress(config, discovery);
    for (const note of address.notes) say(`qc-link-mcp: ${note}`);

    const version = await checkContractVersion(address.apiUrl);
    if (!version.compatible) {
        say(`qc-link-mcp cannot start: ${version.message}`);
        return { started: false, reason: version.message };
    }
    say(version.message);

    // Introspection only on a QC-Link that can answer (TD-12): "too old to ask" must stay distinct from
    // "token rejected". A definitive 401 refuses to start (TD-7), like an incompatible contract.
    const info = discovery.described ? discovery.info : undefined;
    const tokenPage = tokenPageFor(info, address.apiUrl);
    let source: FactsSource = 'contract_too_old';
    let facts: TokenFacts = UNKNOWN_FACTS;
    let reason: string | undefined;
    if (supportsFeature(version.serverVersion, 'tokenIntrospection')) {
        const outcome = await introspect(address.apiUrl, config.token, tokenPage, STARTUP_TIMEOUT_MS);
        if (outcome.kind === 'rejected' || outcome.kind === 'unreachable') {
            say(`qc-link-mcp cannot start: ${outcome.message}`);
            return { started: false, reason: outcome.message };
        }
        if (outcome.kind === 'known') {
            source = 'introspected';
            facts = outcome.facts;
        } else {
            source = 'unverified';
            reason = outcome.reason;
        }
    }

    const report = buildReport({
        source,
        facts,
        reason,
        instance: info?.name,
        address: address.apiUrl,
        contract: version.serverVersion,
        legacyShape: config.legacyToken,
        tokenPage,
        now: new Date(),
    });
    for (const line of report.lines) say(`qc-link-mcp: ${line}`);

    const clientConfig = { apiUrl: address.apiUrl, token: config.token };
    const clientOptions = { facts, tokenPage, webOrigin: webOriginFor(info, address.apiUrl) };
    const client = new QcLinkClient(clientConfig, version.serverVersion, clientOptions);
    // Write tools only for a token QC-Link said is read-write; unknown is not enough (128 FR-1 AC-1.2).
    const writeClient =
        facts.permission === 'read_write'
            ? new QcLinkWriteClient(clientConfig, version.serverVersion, clientOptions)
            : undefined;
    const server = buildServer(client, report.instructions, writeClient);
    await server.connect(new StdioServerTransport());

    say(
        writeClient
            ? `qc-link-mcp ready — ${TOOL_REGISTRY.length} read tools and ${WRITE_TOOL_REGISTRY.length} write tools available (read-write token).`
            : `qc-link-mcp ready — ${TOOL_REGISTRY.length} tools available (read only).`
    );
    return { started: true };
};
