---
title: "Pyreon for React developers: hooks, re-renders, effects and keys mapped"
description: "A React-to-Pyreon map: useState to signal, useEffect to effect, useMemo to computed, key to by. Three React habits that break, their symptoms, and one port."
date: 2026-12-12
slug: pyreon-for-react-developers
tags: [react, javascript, signals, webdev]
cover: /blog/covers/pyreon-for-react-developers.png
---

If you write React, you can read Pyreon today: it is JSX, components are functions, props flow down. What changes is when your code runs. A React component function runs on every state change; a Pyreon component function runs **once**, at mount, and a signal change updates only the DOM node that read it. Below: the translation table, the three React habits that break (with what you see on screen), and one component ported line by line.

Why the body runs once, with the compiler output that proves it, is in [Your component runs once](https://pyreon.dev/blog/components-run-once). Here we stay practical.

## What does each React API become?

All the reactive primitives come from `@pyreon/reactivity`; components, control flow and context from `@pyreon/core`. React here means React 19.

| React | Pyreon | The thing that bites |
| --- | --- | --- |
| `const [n, setN] = useState(0)` | `const n = signal(0)` | Read with `n()`, write with `n.set(1)` or `n.update((v) => v + 1)`. `n(1)` is a read that ignores its argument. |
| `useMemo(fn, deps)` | `computed(fn)` | No deps: it tracks the signals it reads. Props it reads must be read as `props.x` inside `fn`. |
| `useCallback(fn, deps)` | a plain function | The body runs once, so the function is created once. Delete the wrapper. |
| `useEffect(fn, deps)` | `effect(fn)` | Runs immediately and re-runs synchronously when a signal it read changes. Return a function to clean up before the next run. |
| `useEffect(fn, [])` | `onMount(fn)` | Runs after mount; a returned function runs on unmount. |
| `useRef(null)` for an element | `createRef<HTMLInputElement>()` | `ref.current` is set on mount, `null` on unmount. A callback `ref={(el) => …}` works too. |
| `useRef(value)` for a mutable box | a `let` in the body | The body runs once, so a local variable already survives "renders". |
| `<Ctx value={v}>` + `useContext(Ctx)` | `provide(Ctx, v)` in the provider's body + `useContext(Ctx)` | A value that changes needs `createReactiveContext`, and consumers call the accessor. |
| `items.map((i) => <li key={i.id}>…)` | `<For each={items()} by={(i) => i.id}>` | `by`, not `key`: JSX keeps `key` for itself, so it never reaches `<For>`. |
| `cond && <X />`, early `return` | `<Show when={() => cond()}>` | An `if (…) return` in the body runs once. |
| `className`, `htmlFor` | `class`, `for` | Plain HTML attribute names. |
| `onChange` on a text input | `onInput` | Pyreon's `onChange` is the DOM `change` event, which fires when the field loses focus. |

## What re-renders, and what does not?

Nothing re-renders. Put a `console.log('setup')` at the top of a Pyreon component and it logs once per mount, however many times you click. What updates is the expression that read a signal:

- a signal read in JSX text or an attribute (`{count()}`, `class={active() ? 'on' : ''}`) is bound to that one node;
- a signal read in a child's prop (`<Price amount={total()} />`) becomes a getter on the child's `props`;
- a read inside `effect()` or `computed()` is tracked;
- a read in the plain body (`const n = count()`) is a snapshot taken at mount.

That last line is the whole adjustment: put the read where the value is used.

## Which React habits break, and what do you see?

### 1. Destructuring props

```tsx
// ✗ the React habit
function Greeting({ name }: { name: string }) {
  return <p>Hello, {name}</p>
}
```

**Symptom:** the first name renders, and when the parent changes it, the paragraph never changes. No error, no warning in the console. Destructuring read the getter once at mount. Write `props.name` where you use it, or `splitProps(props, ['name'])` when you need to carve out a group. `@pyreon/lint` flags this with `pyreon/no-props-destructure`.

### 2. Returning early on loading state

```tsx
// ✗ pinned to whichever branch ran at mount
function Profile() {
  const user = signal<User | null>(null)
  if (!user()) return <Spinner />
  return <h1>{user()!.name}</h1>
}
```

**Symptom:** the spinner stays forever, even after `user` is set. The `if` ran once. Move the condition into JSX: `<Show when={() => user()} fallback={<Spinner />}>…</Show>`. The MCP `validate` tool and `pyreon check` report this as `static-early-return-conditional`.

### 3. Replacing a row object to update it

This is the subtle one, because it is the correct React pattern:

```tsx
const toggle = (id: number) =>
  todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))

<For each={todos()} by={(t) => t.id}>
  {(t) => <li class={t.done ? 'done' : ''}>{t.title}</li>}
</For>
```

**Symptom:** you click, the array updates, and the row's class never changes. `<For>` keeps the row for an unchanged key and runs its callback once per key, so `t` is the object the row was created with. Read the live value by key through a call, which the compiler tracks:

```tsx
const isDone = (id: number) => todos().find((x) => x.id === id)?.done ?? false

<For each={todos()} by={(t) => t.id}>
  {(t) => <li class={isDone(t.id) ? 'done' : ''}>{t.title}</li>}
</For>
```

Or give the field its own signal (`done: signal(false)`) and read `t.done()`. The `validate` tool reports the broken shape as `for-stale-item-field`.

## How do you port a component, line by line?

A contact picker: a search box, a checkbox filter, a filtered list, a count, focus on mount.

```tsx
// React 19
import { useEffect, useMemo, useRef, useState } from 'react'

type Contact = { id: string; name: string; online: boolean }

export function ContactPicker({ contacts, onPick }: {
  contacts: Contact[]
  onPick: (c: Contact) => void
}) {
  const [query, setQuery] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const visible = useMemo(() => {
    const q = query.toLowerCase()
    return contacts.filter((c) => (!onlineOnly || c.online) && c.name.toLowerCase().includes(q))
  }, [contacts, query, onlineOnly])

  useEffect(() => {
    input.current?.focus()
  }, [])

  return (
    <div className="picker">
      <label htmlFor="contact-q">Search</label>
      <input id="contact-q" ref={input} value={query} onChange={(e) => setQuery(e.target.value)} />
      <label>
        <input type="checkbox" checked={onlineOnly} onChange={(e) => setOnlineOnly(e.target.checked)} />
        Online only
      </label>
      {visible.length > 0 ? (
        <ul>
          {visible.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onPick(c)}>{c.name}</button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No matches</p>
      )}
      <p>{visible.length} of {contacts.length}</p>
    </div>
  )
}
```

```tsx
// Pyreon
import { For, Show, createRef, onMount } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'

type Contact = { id: string; name: string; online: boolean }

export function ContactPicker(props: { contacts: Contact[]; onPick: (c: Contact) => void }) {
  const query = signal('')
  const onlineOnly = signal(false)
  const input = createRef<HTMLInputElement>()

  const visible = computed(() => {
    const q = query().toLowerCase()
    return props.contacts.filter(
      (c) => (!onlineOnly() || c.online) && c.name.toLowerCase().includes(q),
    )
  })

  onMount(() => {
    input.current?.focus()
  })

  return (
    <div class="picker">
      <label for="contact-q">Search</label>
      <input
        id="contact-q"
        ref={input}
        value={query()}
        onInput={(e) => query.set(e.currentTarget.value)}
      />
      <label>
        <input
          type="checkbox"
          checked={onlineOnly()}
          onChange={(e) => onlineOnly.set(e.currentTarget.checked)}
        />
        Online only
      </label>
      <Show when={() => visible().length > 0} fallback={<p>No matches</p>}>
        <ul>
          <For each={visible()} by={(c) => c.id}>
            {(c) => (
              <li>
                <button type="button" onClick={() => props.onPick(c)}>
                  {c.name}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <p>
        {visible().length} of {props.contacts.length}
      </p>
    </div>
  )
}
```

What changed, and why:

1. **Props stay an object**, read as `props.contacts` inside `computed`, so a new list from the parent is seen.
2. **`useState` → `signal`.** Two signals; the setters became `.set()`.
3. **`useRef` → `createRef`.** Same `.current`.
4. **`useMemo` → `computed`, deps deleted.** It tracks what it reads.
5. **`useEffect(…, [])` → `onMount`.** Focus after the input is in the document.
6. **`className`/`htmlFor` → `class`/`for`.**
7. **Text input `onChange` → `onInput`.** The checkbox keeps `onChange`: for a checkbox the `change` event fires on every toggle.
8. **The ternary → `<Show>`, `.map` with `key` → `<For by>`.** `<For>` keeps one DOM row per contact and moves rows by key.

Typing a letter re-runs `visible` and touches the rows that came or went, plus the count text. The component function does not run again.

## Context: provider in the body, accessor for values that change

```tsx
import { createReactiveContext, provide, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const ModeCtx = createReactiveContext<'light' | 'dark'>('light')

export function ModeProvider(props: { children?: VNodeChild }) {
  const mode = signal<'light' | 'dark'>('light')
  provide(ModeCtx, () => mode())
  return (
    <>
      <button type="button" onClick={() => mode.update((m) => (m === 'light' ? 'dark' : 'light'))}>
        Toggle
      </button>
      {props.children}
    </>
  )
}

export function Panel() {
  const mode = useContext(ModeCtx) // () => 'light' | 'dark'
  return <section class={mode()}>Current mode: {mode()}</section>
}
```

Consumers do not re-run, so a changing value travels as an accessor that each consumer calls where it renders. Plain `createContext` is for values fixed at mount.

## Checklist for your first Pyreon component

- [ ] Every `useState` is a `signal`; every write is `.set()` or `.update()`.
- [ ] No dependency arrays left. No `useCallback`, no `memo`.
- [ ] Props are read as `props.x` at the place they are used.
- [ ] No `if (…) return` on state in the body; conditions live in `<Show>` or an accessor.
- [ ] Lists use `<For each by>`; row values that change are read by key or are signals.
- [ ] Text inputs use `onInput`; attributes are `class` and `for`.
- [ ] Context values that change come from `createReactiveContext`.

`@pyreon/lint` and the MCP `validate` tool catch most of these. Moving a codebase gradually? [`@pyreon/react-compat`](https://pyreon.dev/docs/react-compat) runs React-shaped hooks on Pyreon's runtime while you convert hot paths. The concept-by-concept reference is [Coming from React](https://pyreon.dev/docs/migrating-from-react), and the full live-or-static table is on [Reactivity rules](https://pyreon.dev/docs/reactivity-rules).

Try the model on a real project: `npm create @pyreon/zero@latest`.
