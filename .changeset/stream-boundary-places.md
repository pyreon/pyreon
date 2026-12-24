---
'@pyreon/runtime-server': minor
---

A streamed `<Suspense>` stands where `renderToString` has it, whatever its parent is (#5281). The fallback of a late boundary was in a `<div>`, which the browser does not take everywhere: it moved it out of a `<table>` and ended a `<p>`, an `<svg>` or a `<math>` with it, and the content followed it there. Now nothing is put around the fallback. It goes out between the two comments that mark the boundary in `string` mode, and the content takes its place there, so the page ends as the same page in both modes. That holds for a table, its rows and its cells, lists, `<select>`, `<svg>` and `<math>`, and a declarative shadow root in late content is one.

The browser reads the content of a `<title>`, a `<textarea>`, an `<iframe>` or a `<noscript>` as text, and the content of a `<template>` is no part of the page. A boundary in one of them is waited for, and the element is sent complete.

**Upgrading:** the `<div id="pyreon-s-…">` around a streamed fallback is gone. A CSS rule or a test that relied on it no longer matches: a fallback that has to be a block needs an element of its own. The fallback has to be markup that is allowed where the boundary stands, so in a `<tbody>` it is a `<tr>`.
