---
'@pyreon/runtime-server': patch
'@pyreon/core': patch
---

A streamed `<ErrorBoundary>` whose children fail after its content went out now shows its fallback (#5185). Before, the failing component was left out and the content already sent stayed.

Once the children finish, the boundary writes an inline script that replaces its whole range with the fallback. The script carries the stream nonce. The document ends up as string mode renders it, so hydration adopts the fallback. The error is reported once, as a caught error.

- The fallback is parsed in the range's own context, so a boundary inside a `<table>`, a `<select>`, an `<svg>` or a `<math>` gets the same nodes and namespaces as in string mode.
- Inside `<svg>` or `<math>` the script waits until the stream is back in HTML content: after the foreign root closes, or when the shell ends.
- Nothing is removed before the replacement is parsed. A range the script cannot find is left as it is.
- The fallback travels as a script string with every `<` escaped, so its markup cannot end the script.

A throw from an expression inside elements that already went out now closes what it opened: the elements, the accessor ranges, a `<For>` list and a compiled template's static tags. This also keeps the shell balanced when a component is left out there. An async template hole that the stream never reached is no longer an unhandled rejection.

The status and headers that already went out cannot change. A route's error page that renders after the headers answers 200 with the app's cache header; this limit is documented.
