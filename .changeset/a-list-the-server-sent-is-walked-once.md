---
"@pyreon/runtime-dom": patch
---

A `<For>` or a keyed `.map()` whose rows are the ones the server sent, in the same order, is hydrated in one walk: no update of the whole list runs after it, and `by` is asked once for each row instead of twice. A `by` that gives a new object for each call no longer makes the browser build all rows again at that moment.

When two rows of a list that differs from the one of the server have the same key, the first one is shown, as in any other update, and not the last.

Upgrade: none
