---
title: "Reactivity in Depth"
description: "How Pyreon's signals, computeds, and effects work — the components-run-once model, where reactivity lives, batching, untracking, and selectors."
---

Pyreon's reactivity is fine-grained: a signal change updates exactly the DOM that depends on it, never a component re-render. The mental model is one rule:

> **Components run once. What's reactive depends on WHERE you read a signal.**

Master that rule and every other behavior follows.

## The three primitives

```tsx
// @check
import { signal, computed, effect } from '@pyreon/reactivity'

const count = signal(0)                       // read: count(), write: count.set(1)
const double = computed(() => count() * 2)    // derived, cached, auto-tracked
effect(() => console.log('count is', count())) // re-runs when count changes
```

- `signal<T>(initial)` — a callable. `count()` reads (and subscribes the current scope), `count.set(v)` / `count.update(fn)` write.
- `computed(fn)` — a memoized derived signal; recomputes only when a dependency changes.
- `effect(fn)` — a side-effect that re-runs when its tracked dependencies change. Return a cleanup function or use `onCleanup`.

Signals, computeds, and effects, live:

<Example file="./examples/reactivity/signals-read-write-react" />

Derived values with `computed`:

<Example file="./examples/reactivity/computed-derived-values" />

Side effects on change:

<Example file="./examples/reactivity/effects-side-effects-on-signal-change" />

## Where reactivity lives

Because components run once, a signal is reactive only where it's read inside a tracking scope:

```tsx
function Counter() {
  const count = signal(0)

  return <button onClick={() => count.update((n) => n + 1)}>{count()}</button> // stays up to date
}
```

- **DOM text / attributes with signal reads** → reactive (the compiler wraps them).
- **Component props containing signal reads** → reactive (the compiler wraps with `_rp`).
- **`const x = props.y` in JSX** → reactive (the compiler inlines `props.y` back at the use site).
- **Destructuring props / `let` from props** → captured once, **static**.

## Batching and untracking

- **`batch(fn)`** — coalesce multiple writes into one update pass. Three-plus writes in a row should be batched.
- **`untrack(fn)`** — read signals without subscribing, when you want a value but not a dependency.
- **`createSelector(source)`** — O(1) keyed membership for large lists (e.g. selected-row highlighting) instead of O(n) per-row checks.

```tsx
import { batch, signal } from '@pyreon/reactivity'

const first = signal('Grace')
const last = signal('Hopper')

batch(() => {
  first.set('Ada')
  last.set('Lovelace')
}) // one update, not two
```

## Common pitfalls

- **`signal(5)` to write.** That reads and ignores the argument. Use `signal.set(5)` / `signal.update(n => n + 1)`. (Dev mode warns.)
- **Reading a signal before the JSX.** `const n = count()` in the component body is read once. Write `{count()}` in the JSX: [How to read a signal](/docs/reactivity-rules#how-to-read-a-signal).
- **Replacing an item in a keyed list.** The row stays as it was built: [When an item changes](/docs/patterns/keyed-lists#when-an-item-changes).
- **Destructuring props.** `const { value } = props` captures once. Read `props.value` in the reactive scope, or use `splitProps`.
- **`.peek()` inside an effect/computed.** It bypasses tracking — only use it deliberately for loop-prevention or imperative-ref reads.

## Related

- [Reactivity reference](/docs/reference/reactivity) · [Reactivity Rules](/docs/reactivity-rules)
- [Signal reads and writes](/docs/patterns/signal-writes)
- [Performance](/docs/guides/performance) · [State Management](/docs/guides/state-management)
