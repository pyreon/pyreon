---
'@pyreon/core': patch
'@pyreon/svelte-compat': patch
---

A Svelte component whose element ref writes a store it shows (`<p ref={(node) => box.set(node)}>`) no longer re-renders without end. It renders once more when its element appears or goes, and otherwise only for other changes.
