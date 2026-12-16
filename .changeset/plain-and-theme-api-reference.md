---
'@pyreon/core': patch
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

API reference only: the core manifest documents the `@pyreon/core/plain` markers (`state`, `state.raw`, `state.from`, `derived`, `derived.from`, `signalOf`) with signatures, examples and the usual mistakes, so MCP `get_api({ package: 'core/plain', symbol: 'state' })` answers. The zero manifest's theme entry also names `themeScript`, `themeScriptCspHash` and `setSSRThemeDefault`, so `get_api` finds them. `@pyreon/mcp` ships the regenerated API reference with these entries.
