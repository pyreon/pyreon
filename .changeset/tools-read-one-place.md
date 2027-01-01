---
"@pyreon/loom": minor
"@pyreon/mcp": minor
---

`get_pattern` of the MCP server gives the patterns of Pyreon also in a project that has a folder `docs/patterns` of its own. It read that folder instead.

Loom no longer reads `loom:theme`, the key for its theme before it took the one that pyreon.dev and Atlas use.

Upgrade: manual — if Loom shows the other theme, choose yours once.
