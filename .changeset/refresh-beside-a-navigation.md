---
"@pyreon/router": minor
---

`router.revalidate()` belongs to the page on the screen, and so does the refresh of a `staleWhileRevalidate` page. A navigation that is refused does not touch it: save a form, click a link, answer "stay", and the page shows the new data. When another page comes first, the refresh ends there without an error, and only a layout that stays gets its data. When a click that started before `revalidate()` changes the query, or the key of a layout's data, the loaders of what stays run again for the new address. The `signal` of every loader whose data is not needed any more is aborted.

`await router.revalidate()` ends when its loaders have ended, and never waits for a navigation, so a guard or a `beforeLeave` can await it. When one of them throws `redirect()`, the router goes there afterwards: at once, or when the navigation that runs has ended and the page, or the layout whose loader it is, is still there.

Of two answers for one address the one of the later load counts, whichever ends first: refreshes, navigations and prefetches.

Upgrade: manual — code that calls `await router.revalidate()` and then needs the page that a loader's `redirect()` leads to has to wait for that navigation, for example with `router.afterEach()`.
