---
"@pyreon/elements": patch
---

A layer of `Overlay` or `useOverlay` that has no width of its own stands at its trigger, or a modal in its place in the window, from the first frame: it is measured with its `position` set and without the offsets of its last place. A field in it that takes the focus as it opens no longer scrolls the page.

The `trigger` and content functions of `Overlay` name every ARIA prop that they get in their types: `aria-expanded`, `aria-haspopup` and `aria-describedby` for the trigger, `role`, `id` and `aria-modal` for the content.
