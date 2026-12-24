---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/head': patch
'@pyreon/router': patch
'@pyreon/charts': patch
'@pyreon/form': patch
'@pyreon/i18n': patch
'@pyreon/permissions': patch
'@pyreon/query': patch
'@pyreon/rocketstyle': patch
'@pyreon/ui-core': patch
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
---

In a React or Preact compat app, a provider of Pyreon (`RouterProvider`, `PyreonUI`, `QueryClientProvider`, `HeadProvider` and the others) is set up once and stays when its parent renders again. Its children change in place, whatever they are: an element, a text or nothing. So a router no longer ends when `{user ? <App /> : null}` changes below it.

A component you mark with `nativeCompat()` that reads `props.children` once, while it sets up, is mounted again when they change from or to a text, a number or nothing. To keep its state, read them in a function: `{() => props.children}`. One case is not followed: a component that reads them in an effect or a `computed()`, and shows what it read once inside an element of its own.
