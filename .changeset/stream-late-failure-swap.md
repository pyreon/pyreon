---
'@pyreon/runtime-server': patch
'@pyreon/core': patch
---

A streamed `<ErrorBoundary>` whose children fail after its content went out now shows its fallback (#5185). Before, the failing component was left out and the content already sent stayed.

Once the children finish, the boundary writes the fallback in a `<template>`, with an inline script that replaces the boundary's whole range with it. The script carries the stream nonce. The document ends up as string mode renders it, so hydration adopts the fallback. The error is reported once, as a caught error.

The status and headers that already went out cannot change. A route's error page that renders after the headers answers 200 with the app's cache header; this limit is documented.
