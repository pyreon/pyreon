---
'@pyreon/runtime-server': patch
---

A `<style>` of your app keeps a media or container query like `@media (400px<width)` when the server renders it. It came out with an escape in the condition, and the browser dropped the rule. The styles of a stream go through the same function now.
