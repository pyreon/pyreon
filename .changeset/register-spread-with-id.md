---
'@pyreon/compiler': minor
'@pyreon/lint': minor
'@pyreon/cli': patch
'@pyreon/mcp': patch
---

New check for an element that spreads a form `register(…)` result and also sets `id` (`<input id="email" {...form.register('email')} />`). `register()` returns its own `id`, which `labelProps()` and `errorProps()` pair with, so in either order a label or an error points at nothing. `detectPyreonPatterns` (MCP `validate`, `pyreon doctor`, `pyreon check`) reports it as `register-spread-with-id`, and `@pyreon/lint` adds `pyreon/no-id-with-register-spread` to `recommended` (145 rules). Both suggest `<label {...form.labelProps('email')}>`. The `register()` API is unchanged.
