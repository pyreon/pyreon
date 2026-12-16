---
'@pyreon/compiler': minor
'@pyreon/lint': minor
'@pyreon/cli': patch
'@pyreon/mcp': patch
---

New check for an element that spreads the `register(…)` of a `@pyreon/form` binding (`useForm`, `useFormContext`, `useField`) and also sets `id` (`<input id="email" {...form.register('email')} />`). `register()` returns its own `id`, which `labelProps()` and focus-on-error use: with the spread last a `<label for>` points at nothing; with `id` last, `labelProps().for` and `focusFirstError` miss the field. Another library's `register` (react-hook-form's, in a compat project) is not reported. `detectPyreonPatterns` (MCP `validate`, `pyreon doctor`, `pyreon check`) reports it as `register-spread-with-id`, and `@pyreon/lint` adds `pyreon/no-id-with-register-spread` to `recommended` (145 rules). Both suggest `<label {...form.labelProps('email')}>` (`field.labelProps()` for a `useField` binding). The `register()` API is unchanged.
