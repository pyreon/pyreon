---
'@pyreon/runtime-dom': patch
---

A keyed `.map()` row mounted again keeps updating. A compiled keyed row (`<li key={row.id}>`) is one item that disposes its bindings when it is unmounted; when the same item objects were mounted again through the keyed list (a memoised keyed mapping behind `{() => open() ? rows() : null}`, closed and reopened, or a row item that left the list and came back), the list re-inserted the disposed row, and its text and attributes no longer followed their signals. The item now rebuilds itself on its next use after an unmount, so every mount path (the keyed list, `mountChild`, hydration) gets a live row. Teardown reads the row's element before disposing it, so an unmount never builds a row that nothing disposes, and a row's bindings are disposed exactly once.
