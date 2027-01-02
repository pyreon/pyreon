---
"@pyreon/core": minor
"@pyreon/runtime-dom": patch
"@pyreon/svelte-compat": patch
---

`onMount` takes an `async` callback on the web, as on iOS and Android. Only a function that the callback returns is its cleanup, so nothing is logged any more when the component is removed. An `async` callback has no cleanup function, and after an `await` the component can be gone. Set a flag in `onUnmount`, and start nothing once it is set.

Upgrade: manual — only for a renderer of your own that runs the hooks in `LifecycleHooks['mount']`: what a hook returns can be a promise now, so call it only when it is a function.
