---
"@pyreon/runtime-dom": patch
---

A `<For>` or a keyed `.map()` whose rows are the ones the server sent, in the same order, is hydrated in one walk: no update of the whole list runs after it, and `by` is asked once for each row instead of twice.

Upgrade: none
