#!/usr/bin/env bash
# One-time setup of a clone: install, build, put `qc-link-mcp` on PATH, say how to register it.
# Safe to re-run; `npm run update` is the same thing after a `git pull`.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
  echo "qc-link-mcp needs Node 20 or newer; this is $(node -v 2>/dev/null || echo 'not installed')." >&2
  exit 1
fi

# `npm ci` runs the `prepare` script, which builds dist/.
npm ci
test -f dist/index.js || { echo "The build did not produce dist/index.js." >&2; exit 1; }

entry="$(pwd)/dist/index.js"
if npm link >/dev/null 2>&1; then
  command_line="qc-link-mcp"
else
  # A system-owned Node needs sudo for a global link; do not escalate silently.
  echo "Could not put qc-link-mcp on PATH (npm link needs write access to the global prefix)." >&2
  echo "Using the absolute path instead; it keeps working after every update." >&2
  command_line="node $entry"
fi

cat <<MSG

qc-link-mcp $(node -p "require('./package.json').version") is built.

1. Create a token in QC-Link: Settings -> API tokens  (dev: https://dev-qc-link.innago.com/settings?tab=pat)
2. Register it with Claude Code:

   claude mcp add qc-link \\
     --env QC_LINK_URL=https://api-dev-qc-link.innago.com \\
     --env QC_LINK_TOKEN=qclp_your_token_here \\
     -- $command_line

   Claude Desktop: use "command": "node", "args": ["$entry"] (a desktop app does not see your shell PATH).

Update later with:  npm run update   then restart the assistant.
MSG
