---
'@pyreon/runtime-dom': minor
---

An update that fails halfway leaves nothing behind. When the content of a `<Show>`, a condition, `{() => …}` or a list row threw while it was built, the parts before the error kept running, also after the page was unmounted, and `<Show when={open}>` stayed empty when `open` got the same answer again. Now those parts end (their `onUnmount()` runs), their nodes are removed, and the next update builds the content again. One gap: static nodes of a failed list row stay until the row goes.
