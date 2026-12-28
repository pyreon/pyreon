---
"@pyreon/server": minor
"@pyreon/head": patch
"@pyreon/zero": minor
---

An `index.html` or a custom `template` may leave out Pyreon's comments. A comment that is missing gets its place, by one rule for `createHandler` in string and streaming mode, `processTemplate`, `compileTemplate`, zero's static build, its built server and dev:

- `<!--pyreon-head-->`: before `</head>`.
- `<!--pyreon-app-->`: inside the element with `id="app"`, in place of what it holds.
- `<!--pyreon-scripts-->`: before `</body>`.

A template with no place for the page or for the head tags is an error that names the comment to add. In a zero app it stops the build, and dev shows it.

Several zero dev servers in one process each read the `index.html` of their own project.

Upgrade: manual — only for a template that differs from the default: an app whose `index.html` has neither `<!--pyreon-app-->` nor an element with `id="app"` adds `<div id="app"><!--pyreon-app--></div>`. One with neither `<!--pyreon-head-->` nor a `<head>` or `<body>` tag adds `<head></head>`. A comment inside the `<html>` or `<body>` tag moves behind the tag; the attributes come from `useHead({ htmlAttrs, bodyAttrs })`. Without `<!--pyreon-app-->`, a loading text inside `#app` is replaced on every page that is not `mode: 'spa'`, also on a route with `renderMode = 'spa'`.
