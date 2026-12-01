---
'@pyreon/head': minor
'@pyreon/server': patch
'@pyreon/zero': patch
---

`useHead({ htmlAttrs, bodyAttrs })` now reaches the served HTML (#5002). SSG, string-mode SSR (and so ISR cache hits), islands-only pages, the 404 page and `vite dev` wrote the head tags but left `<html>` / `<body>` as the template had them, so every prerendered page and every locale shipped the template's `<html lang>` until hydration. The attributes are now written into the template's own `<html>` / `<body>` start tags. The page's value wins per attribute; `class` is merged with the template's (a theme class on `<html>` survives). Values are escaped, and event-handler or malformed names are dropped.

- `@pyreon/head/ssr` exports `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)` for custom pipelines.
- `@pyreon/server`: `renderPage` returns `htmlAttrs` / `bodyAttrs`. `TemplateData` (for `processTemplate` / `processCompiledTemplate`) accepts them.
- On the client, `htmlAttrs: { class }` on `<html>` / `<body>` now adds and removes only its own tokens, instead of replacing the template's class.

Streaming mode (`ssr: { mode: 'stream' }`) still flushes the shell before the app renders and carries no `useHead()` output; there the attributes are applied after hydration, as before.

Upgrade note (`@pyreon/head`): `useHead({ htmlAttrs: { class } })` / `bodyAttrs: { class }` used to REPLACE the element's whole `class` on the client, dropping the template's classes. It now adds its tokens and later removes only those, tracked in `data-pyreon-head-class`. If you relied on the replacement to clear a template class, remove that class from the template instead.
