---
'@pyreon/compiler': patch
---

`diagnoseError` (and `pyreon doctor diagnose` / the MCP `diagnose` tool) explains two messages streaming SSR logs: a `renderToStream` `shellPrefix` / `interleave` hook that threw, and a streamed page's `useHead()` head that could not be serialized.
