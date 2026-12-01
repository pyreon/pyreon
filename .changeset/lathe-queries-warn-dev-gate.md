---
'@pyreon/lathe': patch
---

The `queries` plugin's hint for query options passed as a hook's first argument (`lathe$queryOptionsInArgs`) is now dev-only: gated on `process.env.NODE_ENV !== 'production'` in the helper and at each call site, so production builds drop it and the generated file passes `pyreon/dev-guard-warnings` (#4925). The generated queries module declares the one `process` field it reads, so it typechecks without Node's types. In a queries module that emits the hint, an operation named `process` is imported as `process$ep`; its endpoint, hook, MCP tool name and mock key keep their names.

The `validate: 'warn'` warnings in the generated fetch/axios/ky runtime and in `streamEvent` still report in production, as designed, and now carry the same `pyreon-lint-disable-next-line pyreon/dev-guard-warnings` comment `@pyreon/http` uses, so `pyreon-lint` passes over the whole generated client.
