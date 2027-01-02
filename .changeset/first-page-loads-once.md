---
"@pyreon/zero": minor
"@pyreon/router": minor
"@pyreon/a11y": patch
---

An app without a page from the server loads its first page once, when it is mounted. Its guards are asked once, and its layouts and its `pendingComponent` show while the loaders run. A page whose middleware runs on the server shows when the server has answered.

`afterEach` runs after every page that is shown in the browser, and so once for the first page, whether the browser renders it or takes it over from the server's HTML. `from.matched` is empty then, also when a guard has sent the visitor to another page. It does not run again when the same page comes back after `resetScope()`. The route announcer says nothing on the first page, unless a guard has sent the visitor to another one.

`meta.title` is the title of the document for the first page, too, as for every page that a click opens. It can then take the place of a title that a layout sets: always when the page shows later than the layout, because its code, its data or the answer of a guard comes later.

A first page that failed is loaded again by a click on its own link.

Upgrade: manual — if your app counts the first page itself when it starts, beside an `afterEach` hook that counts pages, remove that line: the hook hears of the first page now. If a layout sets the title, look at a first page that has a `meta.title`: its title can be the plain `meta.title` now, as after a click. Write the whole title into `meta.title`, or set it with `useHead()` in the page.
