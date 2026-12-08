---
'@pyreon/runtime-dom': patch
'@pyreon/zero': patch
---

Reference fixes, no runtime change. `@pyreon/runtime-dom`'s API reference (and the MCP `get_api` tool) now documents `onHydrationMismatch`, the telemetry hook for hydration mismatches, which shipped in 0.52.0 without an entry. The `cspMiddleware` JSDoc example in `@pyreon/zero` imports it from `@pyreon/zero/csp`, the only entry that exports it, instead of `@pyreon/zero`.
