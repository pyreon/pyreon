---
"@pyreon/reactivity": minor
---

A value that was set on a `linked()` stays until something its source reads changes, also when the source builds a new array or object each time:

```ts
const items = signal([1, 2, 3])
const first = linked(() => items().filter((x) => x > 1), (list) => list[0])

first.set(4)
first() // before: 2, now: 4
items.set([5, 6])
first() // 5, as before
```

`.set()` and `.update()` do not run the source again. A write also counts when the source has only thrown so far.

Upgrade: manual, only for code that called `.set()` to run such a source again. Change a signal that the source reads instead:

```ts
// before: any write ran the source again
const draft = linked(() => ({ ...load(id()) }))
draft.set(draft.peek())

// now
const again = signal(0)
const draft = linked(() => {
  again()
  return { ...load(id()) }
})
again.update((n) => n + 1)
```
