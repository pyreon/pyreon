---
"@pyreon/zero": minor
"@pyreon/server": minor
"@pyreon/runtime-server": minor
"@pyreon/core": patch
"@pyreon/vite-plugin": patch
---

The HTML of a page links the stylesheets of the islands that it shows, so an island has its styles from the first paint and without JavaScript, also one with `hydrate: 'never'`. Islands that the code of the page only imports are not among them. On a page with `hydrate = 'islands'` the stylesheets of its `lazy()` components are linked as well, because their scripts never load there.

In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded, or has failed to.

They come after the stylesheets of the page, where the browser added them until now, so the same rule wins as before.

For your own server, `clientStyles` of `createHandler` and `renderPage` takes `islands`: the stylesheets of each island, by its name. `renderToStream` takes `beforePart`, which writes markup in front of each part that the stream waited for.

Upgrade: none
