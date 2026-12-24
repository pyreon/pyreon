---
'@pyreon/solid-compat': minor
---

`observable()` and `from()` work with rxjs and `svelte/store`, as in Solid:

- `observable(signal).subscribe()` takes a function too, not only an object with `next`. What the observer reads is not followed.
- A subscription ends with the component, effect or root that made it, and a component subscribes once. Each render used to add one that stayed.
- `rxjs`'s `from(observable(signal))` finds it by `Symbol.observable`.
- **Breaking:** `from(source)` subscribes with a function, as Solid does, and no longer with an object that has `next`. It takes a first value, `from(source, 0)`, and a source whose `subscribe()` returns a function to end it.
