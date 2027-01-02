---
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
"@pyreon/svelte-compat": patch
---

`onMount` takes an `async` callback on the web, as on iOS and Android. Only a function that the callback returns is its cleanup, so nothing is logged any more when the component is removed. An `async` callback has no cleanup function: use `onUnmount` for what it starts.

Upgrade: none
