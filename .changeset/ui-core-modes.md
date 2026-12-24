---
'@pyreon/ui-core': minor
'@pyreon/core': patch
---

- `cssVariablesPrePaintScript({ fallback })`: the fallback counts only in a browser without `matchMedia`. A device that is set to light gets light. The script also follows the system when the storage is blocked.
- Removed `useStableValue` and `isEqual`. A component runs once, so `useStableValue(value)` always returned `value`: write `value`, or `computed(() => …, { equals })` for a derived object that should keep its identity while its content is the same. `isEqual` had no other use, and it called two different dates, maps, sets or regular expressions equal: compare the fields that matter, or use a library such as `fast-deep-equal`.
- With `init({ cssVariables: true })`, the theme of a nested `PyreonUI` holds only in its own part of the page. It used to replace the theme of the whole page. The server writes no inline style for it any more, so it works under a strict Content Security Policy. Modals, overlays and other portals opened from inside a nested provider take its theme and its mode.
- `@pyreon/ui-core` now asks for exactly its own version of `@pyreon/core`, because it shares an internal context with it. Update both together, as `pyreon upgrade` does.
