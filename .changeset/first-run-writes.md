---
'@pyreon/reactivity': minor
'@pyreon/runtime-dom': patch
---

A component that changes its own list while the list is built for the first time no longer doubles it. With `<For each={() => messages()}>` and a row that marks its message as read in its setup, in `onMount()` or in an effect, the list was built again in the middle of the first build: rows 1, 2, 3, 1, a "Duplicate key" warning, and a row that stayed when the list was cleared. A keyed `.map()` did the same. A condition or an accessor that writes what it reads showed two values: both branches of `<Show when={() => next()}>`, or `<b>1</b><b>0</b>` for `{() => <b>{next()}</b>}`. The page has the last one now. When such an accessor throws in its first run, nothing of it is mounted next to the fallback of the `<ErrorBoundary>` any more.

An accessor that shows nothing at first and an element later ran twice for that update, and the effects of one run stayed until the unmount. It runs once now.

What you may notice: an effect that writes a signal it has read runs again after its first run, not in the middle of it. So the code after the write sees what the first run read, and the cleanup of the first run comes before the second run.

An effect that never comes to rest is named in the development warning, by its `name` or its place in the source.
