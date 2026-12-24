---
'@pyreon/atlas': patch
---

Reactive coverage says "rebuilt" for every binding whose control the catalog's `render` reads itself. A change of that control mounts the preview again, so the binding never updates in place, and the row says how to change that: read the value inside the JSX. It could say "covered" before, because the old binding ran once more right before it was removed.

The percentage of such a component can be lower now, in the panel and in the text `atlas verify-browser` prints. No verdict depends on it.

A `render` that branches on a control (`v.user ? <p>{v.user.name}</p> : <Empty />`) shows the other branch when the value goes, without running the bindings of the old one first.
