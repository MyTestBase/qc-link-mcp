# Research: feature 150

- **Decision**: results chunking stays in the MCP; `/results` keeps its 200 limit. **Why**: the route is shipped and limited server-side; splitting is mechanical. **Alternatives**: raise the server limit (contract change for no user gain).
- **Decision**: bulk status uses `executions/bulk-update` (body `executionIds`, `status`, optional `notes`). Verified in backend: it refuses a closed cycle (130 FR-7), refuses the whole request if any row is automated, refuses two ids of one unit, and 404s ids not in the cycle. **Alternatives**: a new route (not needed).
- **Decision**: many-keys lookup is a new backend call; the case list has no `keys` filter today (checked `testCase.routes.ts`, only `by-key/:key`). **Alternatives**: a list filter (needs paging at hundreds of keys).
- **Finding**: the executions list of a cycle is unpaginated, so reading it once for membership is complete.
