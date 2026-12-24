---
'@pyreon/core': patch
'@pyreon/solid-compat': patch
---

A Solid component whose element ref writes a signal it shows (`<p ref={setNode}>{node() ? …}</p>`) no longer re-renders without end. It renders once more when its element appears, and after that only for other changes. A ref is called with the element only, as in Solid: it no longer gets `null` when the element goes, so `ref={(el) => el.focus()}` does not throw then.
