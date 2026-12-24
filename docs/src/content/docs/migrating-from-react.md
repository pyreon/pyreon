---
title: Coming from React
description: What stays the same, what replaces each hook and library, and how to move an app one component at a time.
---

You already know JSX, components and props, and they work the same way here. One idea is different, and the rest of this page follows from it.

## Components run once

In React, a component runs again on every state change. `useMemo`, `useCallback`, `memo` and dependency arrays are there to avoid the work you did not want.

In Pyreon, a component runs once. Its state is in signals, and when a signal changes, only the text, attribute or effect that read it changes.

```tsx
// React: every click runs the whole function again.
import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)

  return <button onClick={() => setCount(count + 1)}>{count}</button>
}
```

```tsx
// Pyreon: the function runs once. A click changes the number and nothing else.
import { signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)

  return <button onClick={() => count.set(count() + 1)}>{count()}</button>
}
```

To try it in a new app:

```bash
npm create @pyreon/zero@latest my-app
```

## Hooks

`signal`, `computed`, `effect` and `watch` come from `@pyreon/reactivity`. Everything else in this table comes from `@pyreon/core`.

| React | Pyreon | |
| --- | --- | --- |
| `useState(0)` | `signal(0)` | Read it with `count()`. Write it with `count.set(1)` or `count.update((n) => n + 1)`. |
| `useMemo(fn, deps)` | `computed(fn)` | Read it with a call, like a signal. |
| `useEffect(fn, [])` | `onMount(fn)` | Runs once, in the browser, when the elements of the component exist. It may return a cleanup. [Focus and measure one microtask later](/docs/core#onmount). |
| `useEffect(fn, deps)` | `effect(fn)` | Runs again when a signal it read changes. It may return a cleanup, as in React. Unlike in React, it also runs during server rendering. |
| `useRef(null)` for an element | `createRef()` | `ref={field}`, then `field.current`. |
| `useRef(0)` for a value | `let timer = 0` | The component runs once, so a plain variable keeps its value. |
| `useCallback`, `memo` | nothing | A function is created once. |
| `useContext(Theme)` | `useContext(Theme)` | Give a value with `provide(Theme, value)` in a component. There is no `Theme.Provider`. |
| `useId()` | `createUniqueId()` | |
| `useReducer` | `signal` and a function | Or a store from [`@pyreon/store`](/docs/store). |
| `forwardRef` | nothing | `ref` is an ordinary prop: `props.ref`. |
| `lazy`, `Suspense`, `createPortal` | `lazy`, `Suspense`, `Portal` | |

There are no dependency arrays. `effect` and `computed` follow whatever they read, and the list is made new on every run.

## JSX

| React | Pyreon |
| --- | --- |
| `className="card"` | `class="card"`, or `class={{ card: true, open: open() }}` |
| `htmlFor="email"` | `for="email"` |
| `onChange` on a text field | `onInput`. `onChange` is the event of the browser: it comes when the field loses focus. |
| `<select defaultValue="b">` | `<select value="b">`: a plain value is where it starts, and the user can change it |
| `tabIndex`, `readOnly`, `autoComplete` | The same, or the HTML spelling: `tabindex`, `readonly`, `autocomplete` |
| `{open && <Menu />}` | `{open() && <Menu />}` or `<Show when={open()}><Menu /></Show>` |
| `{items.map((item) => <li key={item.id}>…</li>)}` | `<For each={items()} by={(item) => item.id}>{(item) => <li>…</li>}</For>` |
| `style={{ color: 'red' }}` | The same, or text: `style="color: red"` |

`Show` and `For` come from `@pyreon/core`. `<For>` keeps the elements of the items that stay, as `key` does in React.

## Three habits to change

**Read a signal with a call.** `count` is the signal, `count()` is its value.

```tsx
const name = signal('Ada')

const title = <h1>{name()}</h1> // follows the signal
const first = name() // the value at this moment

name.set('Grace') // writes
```

**Read a signal where the value is used.** A read in JSX, in an `effect` or in a `computed` follows the signal. A read in the body of a component gives the value at the start, because the body does not run again.

```tsx
const count = signal(1)

const fixed = count() * 2 // stays 2
const doubled = computed(() => count() * 2) // follows: read it with doubled()
```

**Do not take props apart.** Destructuring reads a prop once.

```tsx
// The title never changes.
function Card({ title }: { title: string }) {
  return <h2>{title}</h2>
}

// The title follows the parent.
function Card(props: { title: string }) {
  return <h2>{props.title}</h2>
}
```

To set some props aside and pass on the rest, use `splitProps(props, ['title'])` from `@pyreon/core`.

[Reactivity rules](/docs/reactivity-rules) has the whole list of what follows a signal and what does not.

## A component, before and after

```tsx
// React
import { useEffect, useMemo, useState } from 'react'

interface Todo {
  id: number
  text: string
  done: boolean
}

export function Todos({ initial }: { initial: Todo[] }) {
  const [todos, setTodos] = useState(initial)
  const [onlyOpen, setOnlyOpen] = useState(false)
  const visible = useMemo(() => todos.filter((todo) => !onlyOpen || !todo.done), [todos, onlyOpen])

  useEffect(() => {
    localStorage.setItem('todos', JSON.stringify(todos))
  }, [todos])

  const finish = (id: number) => setTodos(todos.map((todo) => (todo.id === id ? { ...todo, done: true } : todo)))

  return (
    <>
      <button onClick={() => setOnlyOpen(!onlyOpen)}>{onlyOpen ? 'Show all' : 'Show open'}</button>
      <ul>
        {visible.map((todo) => (
          <li key={todo.id}>
            {todo.text} <button onClick={() => finish(todo.id)}>Done</button>
          </li>
        ))}
      </ul>
    </>
  )
}
```

```tsx
// Pyreon
import { For, onMount } from '@pyreon/core'
import { computed, effect, signal } from '@pyreon/reactivity'

interface Todo {
  id: number
  text: string
  done: boolean
}

export function Todos(props: { initial: Todo[] }) {
  const todos = signal(props.initial)
  const onlyOpen = signal(false)
  const visible = computed(() => todos().filter((todo) => !onlyOpen() || !todo.done))

  onMount(() => {
    effect(() => localStorage.setItem('todos', JSON.stringify(todos())))
  })

  const finish = (id: number) => todos.update((list) => list.map((todo) => (todo.id === id ? { ...todo, done: true } : todo)))

  return (
    <>
      <button onClick={() => onlyOpen.set(!onlyOpen())}>{onlyOpen() ? 'Show all' : 'Show open'}</button>
      <ul>
        <For each={visible()} by={(todo) => todo.id}>
          {(todo) => (
            <li>
              {todo.text} <button onClick={() => finish(todo.id)}>Done</button>
            </li>
          )}
        </For>
      </ul>
    </>
  )
}
```

The effect is inside `onMount` because `localStorage` exists only in the browser. It stops by itself when the component goes away.

## Libraries

| You use | Here |
| --- | --- |
| Next.js, Remix | [`@pyreon/zero`](/docs/zero): pages from files, server rendering, static pages, API routes, server actions |
| React Router, TanStack Router | [`@pyreon/router`](/docs/router): included in Zero |
| TanStack Query, SWR | [`@pyreon/query`](/docs/query) |
| React Hook Form, Formik | [`@pyreon/form`](/docs/form) |
| Redux, Zustand, Jotai | [`@pyreon/store`](/docs/store), or a signal in a module |
| styled-components, Emotion | [`@pyreon/styler`](/docs/styler) |
| Framer Motion | [`@pyreon/kinetic`](/docs/kinetic) |
| TanStack Table, TanStack Virtual | [`@pyreon/table`](/docs/table), [`@pyreon/virtual`](/docs/virtual) |
| react-i18next | [`@pyreon/i18n`](/docs/i18n) |
| React Testing Library | `@pyreon/testing`, see [Testing](/docs/guides/testing) |
| React Native, Expo | [Coming from React Native](/docs/migrating-from-react-native) |

## Moving an app step by step

You do not have to rewrite everything at once. With [`@pyreon/react-compat`](/docs/react-compat), hooks such as `useState`, `useEffect` and `useMemo` run on Pyreon, and your files keep importing from `react`.

1. Add the package and turn the layer on:

   ```bash
   npm install @pyreon/react-compat
   ```

   ```ts title="vite.config.ts"
   import pyreon from '@pyreon/vite-plugin'
   import { defineConfig } from 'vite'

   export default defineConfig({ plugins: [pyreon({ compat: 'react' })] })
   ```

   Where a file has `import React from 'react'`, write `import * as React from 'react'`: the default import does not load ([#5553](https://github.com/pyreon/pyreon/issues/5553)).

2. Move state into signals, in files of their own. A React component that reads `likes()` renders again when the signal changes, so old and new components can share it.

   ```ts title="src/likes.ts"
   import { signal } from '@pyreon/reactivity'

   export const likes = signal(0)
   ```

3. Convert components one at a time. While the layer is on, it handles the JSX of the whole app, so a converted component needs two extra things: wrap it in `nativeCompat`, and write each read in its JSX as a function:

   ```tsx title="src/LikeButton.tsx"
   /** @jsxImportSource @pyreon/core */
   import type { FC } from 'react'
   import { nativeCompat } from '@pyreon/core'
   import { likes } from './likes'

   export const LikeButton = nativeCompat((props: { label: string }) => (
     <button onClick={() => likes.update((n) => n + 1)}>
       {() => props.label}: {() => likes()}
     </button>
   )) as FC<{ label: string }>
   ```

   The first line and `as FC<…>` are for TypeScript: inside this file it checks the JSX as Pyreon JSX, and your React components can use the result like any other component.

   A React component that renders again builds its children anew, and state inside them starts over. State that has to last belongs in a file as in step 2.

4. When nothing imports from `react` any more, remove `compat` from `vite.config.ts`. Then `{likes()}` works as on the rest of this page, and `nativeCompat`, the first line and `as FC<…>` can go.

A library that needs the inside of React, such as a component library with its own renderer, does not run on the compat layer. [React compat](/docs/react-compat#third-party-react-libraries) lists the libraries that were tried.

## Next

- [Quick start](/docs/getting-started): a first app
- [Reactivity rules](/docs/reactivity-rules): what follows a signal
- [Data fetching](/docs/guides/data-fetching) and [Forms](/docs/guides/forms)
