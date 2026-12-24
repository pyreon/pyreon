---
'@pyreon/runtime-server': patch
---

The later `<Suspense>` boundaries of a streamed page show their content also when the first one is in a `<noscript>`, `<iframe>`, `<textarea>`, `<title>` or `<template>`. The script that swaps a boundary in was written there, where a browser does not run it.
