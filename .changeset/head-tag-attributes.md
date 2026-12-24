---
'@pyreon/head': patch
---

The entries of `useHead({ meta, link, script, style })` take `id` and `data-*` attributes in TypeScript too, so an analytics script can carry its `data-domain`. Scripts and links also take `nonce` and `blocking`. A misspelled attribute is still a type error. A tag in a constant of its own takes `data-*` with the new type `WithDataAttributes<ScriptTag>`.
