---
'@pyreon/vue-compat': patch
---

- A lifecycle hook that throws no longer stops the hooks after it. Its error is logged and goes to `registerErrorHandler`; from `onMounted()` and `onUpdated()` it was an uncaught error of the page.
