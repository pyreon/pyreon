---
title: "Pyreon for Solid developers: what is the same and what differs in Solid 2.0 terms"
description: "Solid 2.0 to Pyreon: signals, effects, stores, For keys, context and async compared against both sources. Three Solid habits that break, plus one port."
date: 2026-12-20
slug: pyreon-for-solid-developers
tags: [solidjs, javascript, signals, webdev]
cover: /blog/covers/pyreon-for-solid-developers.png
---

If you know Solid, you already know Pyreon's model: compiled JSX, signals, components that run once, and bindings on individual DOM nodes. What differs is a set of API shapes and a few semantics that matter in practice: Pyreon signals are one callable with `.set()` instead of a getter/setter pair, writes are visible synchronously instead of after a flush, `effect` takes one function instead of a compute/apply pair, `<For>` keys by an explicit `by` function instead of by identity, and a store read in JSX needs an explicit accessor. This post compares **Solid 2.0** (`solid-js` 2.0.5 on npm as of this writing; Solid-side facts from the cheatsheet shipped inside the package) with Pyreon's `main` branch.

Why the component body runs once in Pyreon, with the compiler output, is covered in [Your component runs once](https://pyreon.dev/blog/components-run-once). Still on Solid 1.x? Pyreon mostly kept the 1.x names: `onMount`, `batch`, `splitProps`, `mergeProps`, `ErrorBoundary`.

## What does each Solid 2.0 API become?

| Solid 2.0 | Pyreon | The thing that bites |
| --- | --- | --- |
| `const [n, setN] = createSignal(0)` | `const n = signal(0)`, `n.set(1)`, `n.update((v) => v + 1)` | `n(1)` is a read that ignores its argument. |
| Writes visible after the microtask flush; `flush()` | Writes visible immediately; `batch(fn)` groups them | An effect runs once per write unless you batch (habit 3). |
| `createMemo(fn)` | `computed(fn)` | Same idea, same call to read. |
| `createEffect(compute, apply)` | `effect(fn)`, or `watch(source, cb)` | `effect` takes one function that both tracks and acts. `watch` is the compute/apply split. |
| `onSettled(fn)` | `onMount(fn)` | Return a cleanup from either. |
| `onCleanup(fn)` | `onCleanup(fn)` | In a component body it runs at unmount. |
| `untrack(fn)` | `untrack(fn)` | Same. |
| `createStore` with a draft setter | `createStore(obj)`, mutated directly | `state.count++` is the write. A bare `{state.count}` in JSX is rendered once (habit 1). |
| `merge(…)` / `omit(props, …)` | `mergeProps(…)` / `splitProps(props, [...])` | The 1.x names. |
| `<For each>` keyed by identity; `keyed={fn}`; `keyed={false}` | `<For each={xs()} by={(x) => x.id}>` | `by` is required, and the row callback gets the item as a plain value (habit 2). |
| `<Show when>` with a narrowed-accessor child | `<Show when={() => c()} fallback>` | No function-child narrowing; read the value inside the children. |
| `<Switch>` / `<Match>` | `<Switch>` / `<Match>` | `when` takes a value or an accessor. |
| `<Errored fallback={(err, reset) => …}>` | `<ErrorBoundary fallback={(err, reset) => …}>` | Same two arguments, but Pyreon's `err` is the error itself, not an accessor: `String(err)`, not `err()`. |
| async memo + `<Loading>` | `createResource(source, fetcher)` or `@pyreon/query`; `<Suspense>` for `lazy()` components | Pyreon's `<Suspense>` waits for lazy components, not for data. |
| `<Ctx value={v}>` as provider | `provide(Ctx, v)` in the provider's body | `createContext` takes a default. Values that change use `createReactiveContext`. |
| `ref={el => …}`, `ref={[a, b]}` | `ref={(el) => …}` or `ref={createRef()}` | An object ref with `.current` is also accepted. |
| `@solidjs/web` `render`, `hydrate` | `mount` from `@pyreon/runtime-dom` for a client-only app; `@pyreon/zero` for SSR/SSG/ISR/SPA | With zero, the meta-framework owns the server entry. |

## What stays the same?

- **Props are values at the call site and getters inside.** `<Price amount={total()} />` passes the value, `props.amount` re-reads it, and destructuring freezes it.
- **A read at the top of the body is a snapshot.** Solid 2.0 warns at runtime (`STRICT_READ_UNTRACKED`); Pyreon does not warn (seeding an initial value is a correct use), and where the snapshot is rendered, the editor's Reactivity Lens marks that JSX expression "baked once". One Pyreon convenience: a `const` derived from props is inlined back into JSX by the compiler, so it stays live where you render it.
- **Flow-component callbacks are owners, not tracking scopes.** Read reactive values in JSX, not at the top of a `<For>` callback.

## Which Solid habits break, and what do you see?

### 1. Reading a store property bare in JSX

In Solid, `{store.count}` in JSX is a live binding: the compiler treats any property access as possibly reactive. Pyreon's compiler is narrower. It treats an expression as live when it contains a call (`count()`, `row.label()`) or reads `props.`; a property chain on anything else is written once.

```tsx
import { createStore } from '@pyreon/reactivity'

export function Cart() {
  const cart = createStore({ items: [] as string[] })
  return (
    <div>
      <p>{cart.items.length} items</p>          {/* ✗ rendered once */}
      <p>{() => cart.items.length} items</p>    {/* ✓ live */}
      <button type="button" onClick={() => cart.items.push('Tea')}>Add tea</button>
    </div>
  )
}
```

**Symptom:** the first line stays at "0 items" while the second counts up. Wrap store reads in `() =>`, or keep list state in signals as the port below does.

### 2. Replacing an item and expecting the row to follow

Solid's default `<For>` keys by identity: replace an object and the old row goes, a new one comes, and it shows the new value. Pyreon's `<For>` keys by `by`, keeps the row while the key is unchanged, and runs the row callback once per key with the item as a plain value:

```tsx
const toggle = (id: number) =>
  todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))

<For each={todos()} by={(t) => t.id}>
  {(t) => <li class={t.done ? 'done' : ''}>{t.title}</li>}
</For>
```

**Symptom:** the array changes, the class does not. Give the changing field its own signal (the port does this), or look it up by key through a call: `class={isDone(t.id) ? 'done' : ''}`. The MCP `validate` tool reports the broken shape as `for-stale-item-field`. Leaving out `by` entirely is a TypeScript error, because `by` is a required prop.

### 3. Writing two signals and expecting one update

Solid 2.0 queues writes and applies them at the next flush, so two setters in a row produce one round of updates. Pyreon applies each write immediately:

```tsx
import { batch, effect, signal } from '@pyreon/reactivity'

const first = signal('Ada')
const last = signal('Lovelace')
effect(() => console.log(`${first()} ${last()}`))

first.set('Grace')   // logs "Grace Lovelace" — an intermediate state
last.set('Hopper')   // logs "Grace Hopper"

batch(() => {
  first.set('Alan')
  last.set('Turing')
}) // logs "Alan Turing" once
```

**Symptom:** an effect sees a combination that never existed in your intent, or a request fires twice. Wrap related writes in `batch()`. The upside: `n.set(1); n()` returns `1` and the bound DOM node has already changed, so tests need no `flush()`.

## How do you port a Solid 2.0 component?

```tsx
// Solid 2.0
import { For, Show, createEffect, createMemo, createSignal, createStore } from 'solid-js'

type Todo = { id: number; title: string; done: boolean }

export function TodoList(props: { onRemaining?: (n: number) => void }) {
  const [todos, setTodos] = createStore<Todo[]>([])
  const [draft, setDraft] = createSignal('')
  const remaining = createMemo(() => todos.filter((t) => !t.done).length)

  createEffect(
    () => remaining(),
    (n) => props.onRemaining?.(n),
  )

  const add = () => {
    const title = draft().trim()
    if (!title) return
    setTodos((s) => {
      s.push({ id: Date.now(), title, done: false })
    })
    setDraft('')
  }
  const toggle = (id: number) =>
    setTodos((s) => {
      const t = s.find((x) => x.id === id)
      if (t) t.done = !t.done
    })

  return (
    <section>
      <input value={draft()} onInput={(e) => setDraft(e.currentTarget.value)} />
      <button type="button" onClick={add}>Add</button>
      <ul>
        <For each={todos}>
          {(t) => (
            <li class={{ done: t.done }}>
              <label>
                <input type="checkbox" checked={t.done} onChange={() => toggle(t.id)} />
                {t.title}
              </label>
            </li>
          )}
        </For>
      </ul>
      <Show when={remaining() === 0}>
        <p>All done</p>
      </Show>
    </section>
  )
}
```

```tsx
// Pyreon
import { For, Show } from '@pyreon/core'
import { computed, signal, watch } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'

type Todo = { id: number; title: string; done: Signal<boolean> }

export function TodoList(props: { onRemaining?: (n: number) => void }) {
  const todos = signal<Todo[]>([])
  const draft = signal('')
  const remaining = computed(() => todos().filter((t) => !t.done()).length)

  watch(
    () => remaining(),
    (n) => props.onRemaining?.(n),
    { immediate: true },
  )

  const add = () => {
    const title = draft().trim()
    if (!title) return
    todos.update((list) => [...list, { id: Date.now(), title, done: signal(false) }])
    draft.set('')
  }

  return (
    <section>
      <input value={draft()} onInput={(e) => draft.set(e.currentTarget.value)} />
      <button type="button" onClick={add}>
        Add
      </button>
      <ul>
        <For each={todos()} by={(t) => t.id}>
          {(t) => (
            <li class={{ done: t.done() }}>
              <label>
                <input type="checkbox" checked={t.done()} onChange={() => t.done.update((d) => !d)} />
                {t.title}
              </label>
            </li>
          )}
        </For>
      </ul>
      <Show when={() => remaining() === 0}>
        <p>All done</p>
      </Show>
    </section>
  )
}
```

What changed:

1. **The store became a signal of items, each with a `done` signal.** The list changes by replacement, a row through its own signal, so habit 1 cannot happen and `toggle` disappears.
2. **Tuples became single signals.** `setDraft(v)` → `draft.set(v)`.
3. **`createMemo` → `computed`**, now reading `t.done()`.
4. **`createEffect(compute, apply)` → `watch(source, cb, { immediate: true })`**, which also applies on the first run.
5. **`<For each={todos}>` → `<For each={todos()} by={(t) => t.id}>`.**
6. **`<Show when={…}>` → `<Show when={() => …}>`.** The accessor form makes the condition reactive.

## Checklist for a Solid component

- [ ] Setter calls are `.set()` / `.update()` on the signal itself.
- [ ] Related writes that an effect reads together are inside `batch()`.
- [ ] Two-argument effects became `watch(source, cb)` or a single `effect`.
- [ ] Every `<For>` has a `by`; changing row fields are signals or looked up by key.
- [ ] Store reads in JSX are wrapped in `() =>`.
- [ ] `<Show>` conditions that change use the accessor form.
- [ ] Providers call `provide()` in their body.

Porting a 1.x codebase gradually? [`@pyreon/solid-compat`](https://pyreon.dev/docs/solid-compat) runs Solid-shaped APIs on Pyreon's runtime. The live-or-static table is on [Reactivity rules](https://pyreon.dev/docs/reactivity-rules), and the full primitive reference on [Reactivity](https://pyreon.dev/docs/reactivity).

Try it on a project of your own: `npm create @pyreon/zero@latest`.
