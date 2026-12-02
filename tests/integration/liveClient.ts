import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/**
 * Drives the server the way a real MCP client does — over stdio, through the protocol.
 *
 * The constitution is explicit that a unit test calling a tool handler directly is **not** gate 4 or
 * gate 8: it skips the protocol layer and the tool schema the model actually sees, which is exactly
 * where this repo's bugs will live.
 */
export interface LiveHarness {
    client: Client;
    close: () => Promise<void>;
}

export const startServer = async (env: Record<string, string>): Promise<LiveHarness> => {
    const transport = new StdioClientTransport({
        command: 'npx',
        args: ['tsx', 'src/index.ts'],
        env: { PATH: process.env.PATH ?? '', ...env },
        stderr: 'pipe',
    });

    const client = new Client({ name: 'integration-harness', version: '1.0.0' });
    await client.connect(transport);

    return {
        client,
        close: async (): Promise<void> => {
            await client.close();
        },
    };
};

export const textOf = (result: unknown): string => {
    const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
    return content.map((part) => part.text ?? '').join('\n');
};
