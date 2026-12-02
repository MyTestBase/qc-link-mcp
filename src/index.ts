#!/usr/bin/env node
/**
 * qc-link-mcp — an MCP server over QC-Link.
 *
 * Self-hosted, stdio, and it reaches QC-Link over its REST API — never a database
 * (`BRD-INTEG-2` §7). Authorization and audit are therefore inherited from QC-Link rather than
 * re-implemented here, and no database credential ever lands on a QA's machine.
 *
 * Run it from an MCP client; see README.md for setup.
 */
import { start } from './server.js';

const result = await start();
if (!result.started) {
    // A non-zero exit is what tells the MCP client the server did not come up, rather than leaving
    // it waiting on a handshake that will never complete.
    process.exit(1);
}
