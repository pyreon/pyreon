---
title: "Bring your React app. Change two config lines. Go fine-grained one component at a time"
description: "@pyreon/react-compat runs the React components you already have on Pyreon’s runtime, with near-full public-API parity with React 19. Then convert them to signals one at a time, starting where it pays. What carries over, what differs, and when to switch the layer off."
date: 2027-01-25
slug: porting-a-react-app-with-react-compat
tags: [react, javascript, migration, webdev]
cover: /blog/covers/porting-a-react-app-with-react-compat.png
---

A rewrite is the most expensive way to find out whether a framework is worth it. You spend three weeks porting, and only then do you learn the answer.

`@pyreon/react-compat` gives you a cheaper path. Change two lines of config, run the React components you already have on Pyreon's runtime, then convert them to native Pyreon one at a time, starting with the components where fine-grained updates pay off most. Your app keeps working the whole way, and the payoff is real: on a TodoMVC-shaped benchmark, native Pyreon toggles 1,000 todos about **2.4× faster than React 19** and clears them 3–4× faster (synthetic, author-run, Apple M3 Max; [benchmarks](/docs/benchmarks)).

Here is the full route: what runs as-is, what behaves differently, how a converted component lives inside a compat app, and the moment you switch compat off and let the compiler take over. The compat layer has near-full public-API parity with React 19. It is a migration path, not React, and the differences that matter are below.

## Step 1: point React at the compat layer

```bash
npm install @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon({ compat: 'react' })],
})
```

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/react-compat"
  }
}
```

With `compat: 'react'`, the plugin aliases `react`, `react/jsx-runtime`, `react-dom` and `react-dom/client` to `@pyreon/react-compat` and its `/dom` entry. It also renames `className` and `htmlFor` to `class` and `for` by walking the parsed JSX, never by text replacement. Framework files from `@pyreon/*` keep their real runtime. Your components stay untouched.

Prefer explicit imports? The mapping is one to one:

```tsx
import { useState, useEffect, memo } from '@pyreon/react-compat'
import { createRoot } from '@pyreon/react-compat/dom'
```

## Step 2: know what runs as-is

The compat layer runs React's **value-and-re-render model**, not Pyreon's run-once model. `useState` returns a value, not a getter. The component body re-runs when state changes. Hooks are positional. `useEffect`, `useMemo` and `useCallback` honour their dependency arrays, and stale closures behave exactly as they do in React. This ports unchanged:

```tsx
const [count, setCount] = useState(0)
const doubled = useMemo(() => count * 2, [count])

useEffect(() => {
  const id = setInterval(() => setCount((prev) => prev + 1), 1000)
  return () => clearInterval(id)
}, [])
```

The surface covers React 19's public API: `useReducer`, `useRef`, `useId`, `useSyncExternalStore`, `useImperativeHandle`, `useActionState`, `useOptimistic`, `use`, `useLayoutEffect`, `useInsertionEffect`, plus class components, `forwardRef`, `memo`, `lazy`, `Suspense`, `createContext`, `createPortal`, `cloneElement`, `Children`, `StrictMode` and `Profiler`. We call that **near-full public-API parity**. Here is where the "near" lives.

> **A rewrite is the most expensive way to find out whether a framework is worth it.**

## Step 3: know what differs

| behaviour | React | `@pyreon/react-compat` |
| --- | --- | --- |
| a child when its **parent** renders again | keeps its state, DOM nodes, focus and typed text | the same, except inside `Element` and `Text` of `@pyreon/elements` and components built on them |
| class components | full lifecycle | the same, with small differences in `getSnapshotBeforeUpdate` and `componentDidCatch` |
| `useTransition`, `useDeferredValue`, `startTransition` | put off work | run at once; `useTransition` is pending while an async function runs |
| `useEffect` | after the browser painted | in a microtask, before the browser paints |
| a render that throws, without an `ErrorBoundary` | takes the whole page away | keeps the old content and reports the error |
| `version` | the React version | `19.0.0-pyreon` |

**The first row is the one to know.** A compat layer that rebuilt every child would lose what people typed:

```tsx
// <Editor> holds its own draft in useState.
function Parent() {
  const [count, setCount] = useState(0)
  return (
    <div>
      <button onClick={() => setCount((c) => c + 1)}>{count}</button>
      <Editor />
    </div>
  )
}
```

Click the button, and `<Editor>` keeps its draft, as in React. We tried it with 0.60: after two renders of the parent, the draft and its DOM node were the same, the child's `useEffect(…, [])` had run once, and a class component beside it still had its state.

**Third-party libraries** sort into three groups:

- **Tried, and working:** `@tanstack/react-query`, `zustand`, `jotai`, `swr`, `react-hook-form`, `react-redux`, `virtua` and `@xyflow/react`.
- **Working in part:** `react-aria-components`. Buttons, checkboxes, text fields and dialogs work; select and other lists open empty for now.
- **Not working:** libraries that need the inside of React, with a renderer of their own or reads of React's internal fields.

The plugin also covers the `react` imports inside your dependencies, so none of these needs an alias. The current list is on the [react-compat page](/docs/react-compat#third-party-react-libraries).

## Step 4: convert one component

While everything still re-renders React-style, you get the compat model, not Pyreon's. The payoff arrives when a component moves to signals. Pick a leaf component that renders a lot and holds little cross-component state.

The Pyreon MCP server's `migrate_react` tool does the mechanical part. Here is what version 0.60 says about a small React `TodoList`, with the last two messages shortened:

```text
Changes applied (6):
- Line 1: Removed import from 'react'
- Line 4: useState → signal: todos (reads → todos(), setTodos(v) → todos.set(v))
- Line 5: useState → signal: filter (reads → filter(), setFilter(v) → filter.set(v))
- Line 6: useMemo → computed (dependencies tracked from the signals it reads)
- Line 8: useEffect → effect (dependencies tracked from the signals it reads)
- Line 13: className → class

Remaining issues (manual fix needed):
- Line 3 [props-destructured]: Destructuring props at the component signature captures the values ONCE during setup
- Line 19 [array-map-jsx]: Array.map() in JSX is not reactive in Pyreon. Use <For> for efficient keyed list rendering.
```

Now read the code it hands back. The reads are converted too: `todos.filter(...)` is `todos().filter(...)`, and `setFilter(...)` is `filter.set(...)`. The two remaining issues are yours. The destructured `{ initial }` is harmless here, because `initial` is read once to seed the signal. The `.map()` becomes a `<For>`, as in the next example.

The list of remaining issues comes from the same checks as the MCP `validate` tool, so run that again after your own edits, and the type checker after it.

### Running a converted component inside the compat app

One fact shapes this step: **while `compat: 'react'` is on, the Pyreon JSX compiler skips your files.** Everything goes through the compat JSX runtime, so a converted component gets no compiler help. That means two things:

1. Write reactive reads as explicit accessors, `{() => count()}` and `value={() => filter()}`, because nothing adds the call for you.
2. Wrap the component in `nativeCompat()`, so that its body runs once. Without the mark the body runs again when its parent renders or a signal it read changes, and every signal made in it starts over.

```tsx
import { signal, computed } from '@pyreon/reactivity'
import { For, nativeCompat } from '@pyreon/core'

type Todo = { id: number; text: string; status: 'open' | 'done' }

export const TodoList = nativeCompat(function TodoList(props: { initial: Todo[] }) {
  const todos = signal(props.initial)
  const filter = signal<'all' | Todo['status']>('all')
  const visible = computed(() =>
    todos().filter((t) => filter() === 'all' || t.status === filter()),
  )

  return (
    <div class="todos">
      <select
        value={() => filter()}
        onInput={(e) => filter.set(e.currentTarget.value as Todo['status'])}
      >
        <option value="all">All</option>
        <option value="done">Done</option>
      </select>
      <p>{() => `${visible().length} shown`}</p>
      <ul>
        <For each={visible} by={(t) => t.id}>
          {(t) => <li>{t.text}</li>}
        </For>
      </ul>
    </div>
  )
})
```

This component runs once. A change to `filter` updates the count text and the keyed list without calling the function again, and its React-style parent never hears about it.

We tried that composition with 0.60: a `nativeCompat` child with a signal of its own, under a `useState` parent that rendered twice and passed another label each time. The child's body ran once, its signal kept its value, and the text that reads `{() => props.label}` showed the new label.

One rule comes with it: read a prop that changes in a function. When a component reads a prop only while it is set up and that prop gets another value, the component starts over, so that it never shows an old one. In `TodoList` that is `initial`: another list makes a new `TodoList`.

So convert from the leaves up. State that several components share goes into a module-level signal or a `@pyreon/store` store, which React-style and converted components can both read.

### Framework components ship marked

`RouterProvider`, `RouterView`, `FormProvider`, `Form`, `QueryClientProvider`, `Toaster`, `ErrorBoundary`, `Suspense` and the other framework providers and boundaries already carry the mark. You can use Pyreon's router, forms and query inside a compat app today. Only **your own** Pyreon components whose body must run once need `nativeCompat()`, for example because it makes a signal or a form. Those that only put other components together don't.

Pyreon's hooks work in React-style components too. The ones of `@pyreon/hooks`, `useSubscription()` and `useSSE()` last as long as the component calls them, as React's hooks do. `onMount()`, `effect()`, `useHead()` and `useQuery()` begin and end with each run of the body, so give `useQuery()` a `staleTime`, or it asks the server again on every run.

> **Change two lines of config. Keep shipping. Convert where it pays.**

## Step 5: switch compat off and let the compiler in

When no React-style components remain, remove `compat: 'react'` and set `jsxImportSource` back to `@pyreon/core`. Now the compiler runs on every file. Signal reads in JSX wire straight to the text node or attribute that uses them, static subtrees become cloned templates, and the `{() => …}` accessors you wrote can stay or go: both compile to the same binding. `nativeCompat()` does nothing outside compat apps, so the markers can stay too.

This is where you see Pyreon's model end to end: [components run once](/blog/components-run-once), and an update touches only the node that shows the changed value.

Two React habits to retire at this point. The [reactivity rules](/docs/reactivity-rules) cover both in full:

- **Don't destructure props.** `function Card({ title })` captures `title` once. Read `props.title` where you use it, or use `splitProps`.
- **Early returns run once.** `if (loading()) return <Spinner />` pins the component to whichever branch the first run took. Use `<Show when={() => loading()}>` instead.

## Plan around these

- **One switch for the whole app.** `compat: 'react'` applies to all your files, so converted components run without compiler help until compat is off.
- **`Element` and `Text` of `@pyreon/elements` start their content over** when the component that shows them renders again, and so does a component built on one of them. Put fields and components with state into a plain element.
- **No concurrent rendering.** Code that relies on `useTransition` deferring work needs a different approach.
- **Library support is case by case.** The list above is what was tried. If a library that uses only React's public API breaks, open an issue with a minimal reproduction and we'll dig in.
- **The layer has a size.** A counter in React mode is 24.2 KB gzipped with 0.60.
- **No compat-mode benchmark is published**, so judge Pyreon's speed on converted components, not on an app still running under compat.

## Start your port

```bash
npm create @pyreon/zero@latest
```

Answer "Migrating from another framework?" with React (or pass `--compat react`) to start a new app with compat already wired, or add the two config lines above to the app you have.

- Every hook, its exact semantics and the migration checklist: [@pyreon/react-compat docs](/docs/react-compat) and [Migrating from React](/docs/migrating-from-react)
- Star the repo: [github.com/pyreon/pyreon](https://github.com/pyreon/pyreon)
- Questions, ideas, a bug: open an issue on [GitHub](https://github.com/pyreon/pyreon/issues), where every answer stays findable for the next person.
