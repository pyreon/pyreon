---
'@pyreon/ambient': patch
'@pyreon/calendar': patch
'@pyreon/command': patch
'@pyreon/money': patch
'@pyreon/schedule': patch
'@pyreon/time': patch
'@pyreon/upload': patch
'@pyreon/mcp': patch
---

The API reference now gives the release each API of `@pyreon/ambient`, `@pyreon/calendar`, `@pyreon/command`, `@pyreon/money`, `@pyreon/schedule`, `@pyreon/time` and `@pyreon/upload` actually shipped in. Every entry said "Added in v0.53.0", a release none of these packages was in; they first shipped in 0.54.0, and `openingWindows` and `SpecialHours` in `@pyreon/schedule` (with `openingWindows` from `@pyreon/schedule/fp`) in 0.55.0. The MCP `get_api` notes carry the corrected versions.
