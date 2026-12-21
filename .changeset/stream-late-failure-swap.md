---
'@pyreon/runtime-server': patch
'@pyreon/core': patch
---

A streamed `<ErrorBoundary>` whose children fail after its content went out now shows its fallback (#5185). Before, the failing component was left out and the content already sent stayed.

Once the children finish, the boundary writes the fallback as markup in a `<template>`, and an inline script that replaces its whole range with it. The script carries the stream nonce. The browser's parser builds the fallback, so the swap needs no Trusted Types policy. The document ends up as string mode renders it, so hydration adopts the fallback. The error is reported once, as a caught error.

- A boundary inside a `<table>` (rows straight in a `<table>` too, where the parser inserts the `<tbody>`), a `<select>`, an `<svg>` or a `<math>` gets the same nodes and namespaces as in string mode. In `<svg>`/`<math>` the fallback is parsed inside that root.
- Inside `<svg>` or `<math>` the template and the script wait until the stream is back in HTML content: after the foreign root closes, or when the shell ends.
- Nothing is removed before the replacement is in hand. A range the script cannot find is left as it is.
- A fallback whose raw HTML (`dangerouslySetInnerHTML`) holds a `</template` end tag travels as a script string with every `<` escaped instead. Under Trusted Types that swap is refused (one CSP report) and the page keeps the partial content.

A throw from an expression inside elements that already went out now closes what it opened: the elements, the accessor ranges, a `<For>` list and a compiled template's static tags. This also keeps the shell balanced when a component is left out there. An async template hole that the stream never reached is no longer an unhandled rejection.

The status and headers that already went out cannot change. A route's error page that renders after the headers answers 200 with the app's cache header; this limit is documented.
