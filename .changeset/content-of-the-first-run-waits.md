---
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
---

Content that an accessor builds waits for the accessor's condition from the start. `{() => { const f = failed(); if (!f) return null; return <p>{f.code === 'x' ? <b>x</b> : <i>other</i>}</p> }}` no longer runs its inner parts with `null` when the value goes away right after the content was first shown. The same holds for an accessor that showed text before.

Upgrade: none
