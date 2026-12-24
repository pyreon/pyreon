---
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
'@pyreon/core': patch
'@pyreon/head': patch
'@pyreon/server': patch
---

An async component works after hydration wherever it stands. When it was the root of another component, or stood behind a component that renders nothing, its content from the server stayed on the page but did not follow its signals, and its event handlers did not run. The same goes for a component that is async on the server only, such as an `island()`.

An element in the setup of such a component now reads its values once more when the page is hydrated, as it does in a component without `async`. When a variable changes below the JSX, `const el = <p>{format(n)}</p>; n = 7`, the element shows 7 after that. To keep the value of its line, work it out above the JSX, `const text = format(n)`, and show `{text}`.

The comment in front of an async component's HTML now carries a number when other components were rendered at the same place before it (`<!--$pas2-->`). HTML without the number, for example from a cache, hydrates as before, with one exception: a page that an older version rendered from a function (`renderToString(() => <App />)`). Render such cached pages again after the upgrade: hydration builds them new instead of using their nodes, and an async component at the root of the page does not show.

`hydrateRoot(el, () => <App />)`, a function around the page, hydrates everything in it too. With a `<Suspense>` as the root of the page and an async component in it, that component stayed as the server sent it.
