# @pyreon/core

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./plain`, `./native-plugin`.

Component model, JSX runtime, lifecycle, context, and control-flow components for Pyreon.

`@pyreon/core` provides `h()`, the JSX automatic runtime, lifecycle hooks (`onMount`/`onUnmount`/`onUpdate`/`onErrorCaptured`), a two-tier context system (static vs reactive), control-flow components (`Show`, `Switch`/`Match`, `For`, `Suspense`, `ErrorBoundary`, `Portal`, `Dynamic`), code-splitting via `lazy()`, and props utilities that preserve reactivity through HOC pipelines. **Components run ONCE** — re-rendering on signal change is not the model; reactivity is per-binding via accessors read inside JSX text thunks, effects, or computeds. Sits one layer above `@pyreon/reactivity` and is consumed by both `runtime-dom` (CSR) and `runtime-server` (SSR).

## Install

```bash
bun add @pyreon/core @pyreon/reactivity
```

## TypeScript / JSX setup

In your `tsconfig.json`:

```json
{
  "compilerOptions": {
    "jsx": "preserve",
    "jsxImportSource": "@pyreon/core"
  }
}
```

The compiler (`@pyreon/compiler`, via `@pyreon/vite-plugin`) then transforms JSX into `_tpl()` + `_bind()` templates against this runtime.

## Quick start

```tsx
import {
  onMount, createContext, createReactiveContext, provide, useContext,
  Show, Switch, Match, For, Suspense, ErrorBoundary, lazy,
} from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const ModeCtx = createReactiveContext<'light' | 'dark'>('light')

function Timer() {
  const count = signal(0)
  onMount(() => {
    const id = setInterval(() => count.update(n => n + 1), 1000)
    return () => clearInterval(id)
  })
  return <div>{count()}</div>
}

function Page(props: { items: { id: number; name: string }[] }) {
  const mode = signal<'light' | 'dark'>('dark')
  provide(ModeCtx, () => mode())

  return (
    <Switch fallback={<p>None</p>}>
      <Match when={() => props.items.length > 0}>
        <For each={props.items} by={i => i.id}>{i => <li>{i.name}</li>}</For>
      </Match>
    </Switch>
  )
}

const Heavy = lazy(() => import('./Heavy'))
function App() {
  return (
    <ErrorBoundary fallback={(e) => <p>{String(e)}</p>}>
      <Suspense fallback={<div>Loading…</div>}>
        <Heavy />
      </Suspense>
    </ErrorBoundary>
  )
}
```

## The reactive-vs-static rule

Components run once. What's reactive depends on **where** you read a signal:

```tsx
function List(props: { name: string; items: Item[] }) {
  // STATIC: read once, when the component is created
  const { items } = props

  return (
    <section>
      {/* REACTIVE: text and props that read a prop or a signal */}
      <h2>{props.name}</h2>
      <Badge label={`Hi ${props.name}`} />

      {/* REACTIVE: follows a new list */}
      <For each={props.items} by={(item) => item.id}>
        {(item) => <p>{item.name}</p>}
      </For>

      {/* STATIC: stays on the first list */}
      <For each={items} by={(item) => item.id}>
        {(item) => <p>{item.name}</p>}
      </For>
    </section>
  )
}
```

`const x = props.y` IS reactive: the compiler inlines `props.y` back at the use site when `x` is a `const`. `let x = props.y` is static (mutable, not safe to inline).

## Lifecycle

```tsx
onMount(() => {
  const ws = new WebSocket(url)
  return () => ws.close()  // cleanup runs on unmount
})

onUnmount(() => { /* … */ })
onUpdate(() => { /* after an effect of this component has run again */ })
```

`onMount`'s return value is the cleanup function — there's no separate `useEffect`-style pair. Hook arrays are lazy-allocated; components with no hooks pay zero cost.

## Context

Two flavors, deliberately distinct:

```tsx
// Static context: useContext returns T directly, safe to destructure
const ThemeCtx = createContext<'light' | 'dark'>('light')
const theme = useContext(ThemeCtx)  // 'light' | 'dark'

// Reactive context: useContext returns () => T, call it inside reactive scopes
const ModeCtx = createReactiveContext<'light' | 'dark'>('light')
const getMode = useContext(ModeCtx)
return <div>{getMode()}</div>
```

`provide(ctx, value)` pushes a context frame and auto-cleans up on unmount. `withContext(ctx, value, fn)` is the bounded form for non-component scopes.

## Control flow

```tsx
<Show when={() => isReady()} fallback={<Loading />}>
  <Page />
</Show>

<Switch fallback={<NotFound />}>
  <Match when={() => isAdmin()}><AdminPanel /></Match>
  <Match when={() => isUser()}><UserPanel /></Match>
</Switch>

<For each={items} by={item => item.id}>
  {(item) => <li>{item.name}</li>}
</For>

<Portal><Modal /></Portal>                        // into document.body, or target={() => el}
<Dynamic component={tag()} {...props} />

// Download and show the component when it scrolls into view
<Defer on="visible" chunk={() => import('./Heavy')} fallback={<Loading />} />
```

`<For>` uses **`by`** (not `key`) — JSX reserves `key` as a VNode reconciliation prop. For a condition that changes, give `Show` and `Match` a function: `when={() => isOpen()}`.

### `<UserScope>`: what belongs to the signed-in user

```tsx
<RouterProvider router={router}>
  <UserScope>
    <Header />
    <RouterView />
  </UserScope>
</RouterProvider>
```

While `resetScope('user')` (from `@pyreon/reactivity`) runs at sign-out, what is inside leaves the page, and it is built again from cleared state. `<RouterView>` does this for the pages; `<UserScope>` is for the shell around it. Its page also starts over when another tab signs the user out.

## Suspense + lazy

```tsx
const Heavy = lazy(() => import('./Heavy'))

<Suspense fallback={<div>Loading…</div>}>
  <Heavy />
</Suspense>
```

`lazy()` integrates with `Suspense` — async work inside the lazy module pauses rendering until resolved. SSR streams the fallback then patches in the resolved subtree. The chunk is requested on first use (render, or `Heavy.preload()`), not when `lazy()` is called, and a failed load is retried on the next render (for example an `ErrorBoundary` reset). Several places on a page that wait for the same load share its failure: each shows it, and the module is not requested again for that.

## Async data

```tsx
import { Async, For, type AsyncLike } from '@pyreon/core'

// Any source with pending(), error() and data() is an AsyncLike<T>:
// a @pyreon/query result, or your own.
declare const todos: AsyncLike<{ id: number; title: string }[]>

<Async of={todos} pending="Loading…" empty="No todos yet." error={(e) => <p>{String(e)}</p>}>
  {(rows) => <For each={rows} by={(r) => r.id}>{(r) => <p>{r.title}</p>}</For>}
</Async>
```

`<Async>` shows `pending`, `error`, `empty` or the content. The content gets an accessor (`rows()`), is built once and updates in place: rows keep their elements when new data arrives, and the content stays while a reload runs or fails. Read the accessor inside the JSX; a read outside it runs the content function again.

- `of={[a, b]}` shows several sources together and hands the content one accessor each.
- Without `empty`, an empty array goes to the content, so a list can render its own empty state.
- Pass `error`: the source reports its error and does not throw it, so an `<ErrorBoundary>` does not show it. Without `error`, a failure shows nothing and warns once in development.

## Props utilities

```tsx
import { splitProps, mergeProps, cx, createUniqueId } from '@pyreon/core'

function Button(props: ButtonProps) {
  const [local, rest] = splitProps(props, ['variant', 'size', 'children'])
  const merged = mergeProps({ type: 'button' }, rest)
  const id = createUniqueId()  // 'pyreon-1' — the same id on the server and after hydration
  return (
    <button id={id} class={cx(['btn', `btn-${local.variant}`, local.size && `size-${local.size}`])} {...merged}>
      {local.children}
    </button>
  )
}
```

`splitProps` and `mergeProps` copy property **descriptors** (not values), so getter-shaped reactive props survive. Plain `result[key] = source[key]` fires the getter at copy time and collapses reactivity — use these helpers instead.

The attributes from a spread stay live wherever it stands. The last write of a name decides: with the spread last, as above, a prop of the caller wins.

**`useControllableState`** is the controlled/uncontrolled pattern as one primitive — it lives here (not in `@pyreon/hooks`) because it's a props primitive with no lifecycle, used in the same breath as `splitProps`. `@pyreon/hooks` re-exports it for back-compat.

```tsx
import { splitProps, useControllableState } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

function Switch(props: { checked?: boolean; onChange?: (v: boolean) => void; children?: VNodeChild }) {
  const [own, rest] = splitProps(props, ['checked', 'onChange', 'children'])
  // `value` MUST be a getter, or the controlled prop is read once and frozen.
  const [checked, setChecked] = useControllableState({
    value: () => own.checked,
    defaultValue: false,
    onChange: own.onChange,
  })
  return (
    <button type="button" role="switch" aria-checked={checked()} onClick={() => setChecked(!checked())} {...rest}>
      {own.children}
    </button>
  )
}
```

## Refs and directives

`elementRef()` is a single value that is *both* the ref and the accessor element-consuming hooks want (`useElementSize`, `useClickOutside`, `useDraggable`, …). The runtime already calls a function ref as `ref(el)` on mount and `ref(null)` on unmount — so "called with an argument" means SET and "called with no argument" means READ:

```tsx
import { elementRef } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Card() {
  const el = elementRef<HTMLDivElement>()
  const size = useElementSize(el)   // it IS () => T | null
  return <div ref={el}>{size().width}px</div>
}
```

Without it, wiring N hooks to one element costs three touchpoints each (declare a local, hand-write a `() => el` thunk per hook, wire a callback ref back to the local) — `elementRef` collapses that to two, and N hooks on the same element add none of them. `.current` is kept so it drops into code written against `createRef`.

`use()` composes element **directives** — plain `(el) => cleanup | void` functions — into a single ref callback, so attaching N behaviours costs one attribute instead of N hook calls and a ref attach:

```tsx
import { use, type Directive } from '@pyreon/core'

const clickOutside = (cb: () => void): Directive => (el) => {
  const h = (e: Event) => { if (!el.contains(e.target as Node)) cb() }
  document.addEventListener('mousedown', h)
  return () => document.removeEventListener('mousedown', h)
}

<div ref={use(autoFocus, clickOutside(close), hotkey({ Escape: close }))} />
```

Nothing here is compiler- or renderer-special-cased — `use()` just returns an ordinary `RefCallback`. Cleanups run in **reverse** attach order (LIFO), so a directive whose setup depends on an earlier one tears down first. Falsy entries are skipped, so a directive can be applied conditionally inline: `use(base, isOpen && trapFocus())`. A re-attach without an intervening detach (a `KeepAlive` remount, a re-applied spread) tears the previous registration down first — listeners never pile up.

## ErrorBoundary

```tsx
<ErrorBoundary fallback={(err, reset) => (
  <div role="alert">
    <p>{String(err)}</p>
    <button onClick={reset}>Retry</button>
  </div>
)}>
  <App />
</ErrorBoundary>
```

Captures any error thrown in descendants, in the browser and while the server renders (the fallback is rendered in the failed part's place, the page keeps its 200, and hydration adopts that fallback; in production the fallback receives a generic error so no detail reaches the HTML). `redirect()` and `notFound()` from `@pyreon/router` are not errors and pass through to the boundary outside (a `NotFoundBoundary` takes `notFound()`). Pair with `registerErrorHandler` / `reportError` for telemetry.

## Compiler-emitted helpers

`_rp(fn)`, `_child(read)`, `_wrapSpread(source)`, `makeReactiveProps(raw)`, `REACTIVE_PROP` — emitted by `@pyreon/compiler` and consumed by `runtime-dom` / `runtime-server`. Not user-facing in normal code. If you write a manual HOC pipeline that copies props in plain JS (not via JSX spread), reach for `splitProps`/`mergeProps` — descriptor preservation is load-bearing for reactivity.

`nativeCompat(Component)` — marker that tells `@pyreon/{react,preact,vue,solid}-compat` jsx() runtimes to route the component through `h(type, props)` directly, skipping the compat wrapper. Only relevant for hand-rolled Pyreon-flavored helpers used inside compat-mode apps.

## Common conventions

- `class`, not `className`
- `for`, not `htmlFor`
- `onInput`, not `onChange`, for per-keystroke input updates
- `style={{ … }}` accepts a CSS-object; `style="…"` accepts a CSS string
- `data-*` / `aria-*` attributes typed via template-literal index signatures (catches typos)

## Documentation

Full docs: [pyreon.dev/docs/core](https://pyreon.dev/docs/core) (or `docs/src/content/docs/core.md` in this repo).

## License

MIT

### Native compiler plugin

The native CLI discovers the package's tooling entry from `pyreon.native.plugin`. Direct compiler callers install it explicitly:

```ts
import { createCompiler } from '@pyreon/native-compiler'
import corePlugin from '@pyreon/core/native-plugin'

const compiler = createCompiler({ plugins: [corePlugin] })
```

The compiler peer is optional. The runtime entry does not load compiler tooling.
