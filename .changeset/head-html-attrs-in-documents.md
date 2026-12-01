---
'@pyreon/head': minor
'@pyreon/server': patch
'@pyreon/zero': patch
---

`useHead({ htmlAttrs, bodyAttrs })` now reaches the served HTML (#5002). SSG, string-mode SSR (and so ISR cache hits), islands-only pages, the 404 page and `vite dev` wrote the head tags but left `<html>` / `<body>` as the template had them, so every prerendered page and every locale shipped the template's `<html lang>` until hydration. The attributes are now written into the template's own `<html>` / `<body>` start tags. The page's value wins per attribute; `class` is merged with the template's (a theme class on `<html>` survives). Values follow the element renderer's rule on both server and client (`null` / `undefined` / `false` mean no attribute, `true` is a bare attribute, anything else is `String()`-ed), are escaped, and event-handler or malformed names are dropped. Only the document's real `<html>` / `<body>` start tags are rewritten: tags inside comments, `<script>`, `<style>`, `<textarea>`, `<title>` and `<template>` are skipped. Attribute names are case-insensitive and lower-cased on both halves (`Class` is `class`, merged as tokens; `Lang` and `lang` are one attribute). The server also writes the ownership markers the client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`), so hydration removes exactly what the server's head wrote (a server `light` the client replaces with `dark` does not linger) and never a class the template or the app owns.

Under ISR the attributes are part of the cached HTML: every visitor gets the attributes of the render that filled the cache. Do not derive them from per-request data (for example `lang` from `Accept-Language`, or a theme from a cookie) on an ISR route; use a URL segment per locale instead.

- `@pyreon/head/ssr` exports `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)` for custom pipelines, and `prepareDocumentAttrs(template)`, which locates the two start tags once so a server rendering one template per request only renders the two tags.
- `@pyreon/server`: `compileTemplate` locates `<html>` / `<body>` once, so the per-request cost of the attributes does not grow with the template size.
- `@pyreon/server`: `renderPage` returns `htmlAttrs` / `bodyAttrs`. `TemplateData` (for `processTemplate` / `processCompiledTemplate`) accepts them.
- On the client, `htmlAttrs: { class }` on `<html>` / `<body>` now adds and removes only its own tokens, instead of replacing the template's class.

Streaming mode (`ssr: { mode: 'stream' }`) still flushes the shell before the app renders and carries no `useHead()` output; there the attributes are applied after hydration, as before.

Upgrade note (`@pyreon/head`): `useHead({ htmlAttrs: { class } })` / `bodyAttrs: { class }` used to REPLACE the element's whole `class` on the client, dropping the template's classes. It now adds its tokens and later removes only the tokens it added, tracked in `data-pyreon-head-class`; a token that was already on the element (from the template or the app) is never removed by head. So a template class plus an overriding head class now yields BOTH classes, on the server and on the client: template `class="light"` with `htmlAttrs: { class: 'dark' }` gives `class="light dark"`, where the client used to end with just `dark`. If you relied on the replacement to clear a template class, remove that class from the template instead. A `true` value is now written as a bare attribute (`hidden`, not `hidden="true"`).
