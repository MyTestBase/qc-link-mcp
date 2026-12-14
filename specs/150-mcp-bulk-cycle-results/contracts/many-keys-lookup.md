# Contract (backend sibling 150): many-keys lookup

`POST /projects/:projectId/test-cases/by-keys` body `{ "keys": ["ECOM-1", ...] }` (1 to 200). Role: Viewer. Answer 200:
`{ "found": [{ "key": "ECOM-1", "id": "<uuid>" }], "notFound": ["ECOM-9"] }`. 400 for an empty or oversized list or a non-string key; 404 for a project outside the caller's company. Additive; API contract minor bump (number set by the backend spec). The MCP gates on it by contract level; the exact path and body are settled in the backend spec and mirrored here.
