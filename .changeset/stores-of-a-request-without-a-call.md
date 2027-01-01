---
"@pyreon/runtime-server": minor
"@pyreon/server": patch
"@pyreon/mcp": patch
---

Each request has its own stores without a call. Remove `configureStoreIsolation()`.

`@pyreon/server` no longer sends the state of an `@pyreon/store` from before 0.60. Only an app that mixes versions notices it: its page arrives without the state of its stores.

Upgrade: manual — remove `configureStoreIsolation()`, and upgrade `@pyreon/store` together with `@pyreon/server`.
